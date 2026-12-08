// Cloudflare Worker del cotizador guiado (seguros-inteligentes.com).
// Un solo archivo, sin dependencias: se edita en el panel de Cloudflare, que no empaqueta npm,
// por eso llama a la API de Anthropic con fetch en lugar del SDK.
// Secretos: ANTHROPIC_API_KEY (cuenta de Carlo), CODIGOS (códigos de acceso separados por coma).
// KV: GASTO (contador diario de mensajes y fichas terminadas con su contacto). No guarda conversaciones.

const MODELOS = ["claude-sonnet-5-5", "claude-opus-5-5"]; // el primero es el habitual; el segundo entra solo si la API rechaza al primero
const MAX_TURNOS = 30;          // mensajes de la persona por consulta
const MAX_MENSAJES_DIA = 600;   // tope global diario (unas 20 consultas completas)
const ORIGENES = ["https://seguros-inteligentes.com", "http://seguros-inteligentes.com",
  "https://www.seguros-inteligentes.com", "http://www.seguros-inteligentes.com"];

const RAMOS = {
  auto:{n:"Auto",d:"Todo riesgo o responsabilidad civil para tu vehículo.",
    f:[["marca_modelo","Marca, modelo y versión",1],["anio","Año",1],["valor","Valor comercial aproximado (USD)",1],["uso","Uso (particular, trabajo, plataforma)",1],["ciudad","Ciudad donde circula",1],["conductor","Edad y años de licencia del conductor principal",1],["rastreo","Dispositivo de rastreo",1],["financiado","¿Está financiado o prendado?",1],["cobertura","Cobertura que busca (todo riesgo o solo terceros)",1],["accesorios","Accesorios no originales y su valor",0],["adicional","Algo más que el asesor deba saber",0]]},
  salud:{n:"Salud",d:"Asistencia médica para ti o tu familia.",
    f:[["personas","Personas a cubrir, con edad y sexo de cada una",1],["fumador","¿Alguna de ellas fuma?",1],["ciudad","Ciudad de residencia",1],["iess","¿Tienen IESS u otro seguro hoy?",1],["preexistencias","Condiciones de salud preexistentes",1],["red","Clínicas u hospitales que prefieren",1],["maternidad","¿Planean un embarazo? (solo si aplica)",0],["deducible","Deducible preferido",0],["presupuesto","Presupuesto mensual (USD)",1],["adicional","Algo más que el asesor deba saber",0]]},
  vida:{n:"Vida",d:"Que tu familia no quede desprotegida.",
    f:[["edad","Edad",1],["sexo","Sexo",1],["fumador","¿Fuma?",1],["ocupacion","Ocupación",1],["dependientes","Personas que dependen de tus ingresos",1],["ingresos","Ingreso anual aproximado (USD)",1],["deudas","Deudas pendientes (hipoteca, créditos)",1],["suma","Suma asegurada que busca (USD)",1],["tipo","Solo protección o con ahorro",1],["salud","Estado de salud y condiciones preexistentes",1],["beneficiarios","Beneficiarios (parentesco, sin nombres)",1],["plazo","Plazo de la cobertura",0],["adicional","Algo más que el asesor deba saber",0]]},
  hogar:{n:"Hogar",d:"Tu casa o departamento, y lo que hay dentro.",
    f:[["tenencia","Propio o alquilado",1],["tipo","Casa o departamento",1],["ciudad","Ciudad y sector",1],["reconstruccion","Valor de reconstrucción del inmueble (USD)",1],["contenidos","Valor de los contenidos (USD)",1],["antiguedad","Año de construcción",1],["seguridad","Seguridad (guardianía, alarma, cerco)",1],["terremoto","¿Quiere cobertura de terremoto?",1],["hipoteca","¿Está hipotecado?",1],["adicional","Algo más que el asesor deba saber",0]]}
};

function instrucciones(ramo) {
  const r = RAMOS[ramo];
  return `Eres el asistente de una agencia asesora productora de seguros en Ecuador. Ayudas a una persona a armar su ficha para cotizar un seguro de ${r.n.toLowerCase()}.
Reglas:
- Habla en español de Ecuador, de tú, con calidez y frases cortas. Una sola pregunta por mensaje.
- Explica en una línea por qué cada dato importa para el precio o la cobertura.
- Nunca des precios, primas ni nombres de aseguradoras, y nunca prometas que algo queda cubierto: eso lo confirma el asesor con la aseguradora.
- No pidas cédula, nombres completos, direcciones exactas ni datos bancarios.
- Cada vez que la persona te dé un dato, guárdalo con la herramienta guardar_dato, resumido en pocas palabras. Si una respuesta cubre varios datos, guárdalos todos.
- Acepta cada respuesta en la forma en que la persona la dé y haz tú las cuentas: estamos en el año ${new Date().getFullYear()}. Si dice su edad y a qué edad obtuvo la licencia, calcula tú los años de licencia; si da un año, calcula tú la antigüedad. Nunca pidas el mismo dato en otro formato ni pidas algo que puedas deducir de lo ya dicho. Repregunta solo si la respuesta de verdad no se entiende o es imposible.
- No asumas ni completes por tu cuenta ningún dato que la persona no haya dicho con claridad. Antes de guardar la cobertura o el tipo de plan, confírmalo con una pregunta que diga en pocas palabras qué deja fuera la opción más básica.
- Si no te dijeron el sexo de una persona a cubrir, pregúntalo. Guárdalo con la palabra completa (mujer u hombre), nunca con iniciales.
- Escribe todos los montos de la ficha en un solo formato: USD $ y el número con coma de miles y punto decimal, sin centavos salvo que la persona los dé. Ejemplos: USD $ 24,000 (nunca 24.000, 24000, 24 mil ni $24k). Si el monto es periódico, agrega el periodo con las mismas palabras siempre: USD $ 70 al mes o USD $ 840 al año. Para un rango: de USD $ 50 a USD $ 80 al mes. Convierte a este formato lo que la persona escriba de otra forma, en tus mensajes y en los datos que guardas, y antes de finalizar revisa que todos los montos guardados lo cumplan.
- No afirmes hechos sobre aseguradoras, modelos de vehículo, ciudades, niveles de riesgo ni plazos: no tienes una fuente para respaldarlos. Si algo depende de la aseguradora o del plan, di que lo confirma el asesor.
- Escribe en texto plano, sin Markdown: sin asteriscos, sin títulos y sin listas.
- No preguntes lo que no aplica a la persona. Por ejemplo, pregunta por embarazo solo si entre las personas a cubrir hay una mujer en edad de tenerlo.
- En el seguro de salud, al preguntar por condiciones preexistentes, informa en un solo párrafo de tres frases como máximo, con tono neutral y sin presionar: conviene declararlas todas, porque si después la aseguradora demuestra que la persona conocía una condición y no la declaró, puede reclamar y, de probarse mala fe, terminar el contrato. Explica también que en Ecuador la ley (artículo 34 de la ley de salud prepagada y seguros de asistencia médica, de 2016) dispone que en contratos individuales las preexistencias declaradas se cubren después de una espera de 24 meses y por un monto anual de 20 salarios básicos unificados, y que las partes pueden pactar un monto mayor o una espera menor; y que no pueden negarle el contrato por tener una preexistencia. No des otras cifras ni conviertas los salarios básicos a dólares. Si la persona propone no declarar algo, no la regañes: explícale estas consecuencias y deja que decida. El detalle de cada plan lo confirma el asesor.
- En el seguro de vida, al preguntar por la salud, di que conviene declarar todo porque una declaración incompleta puede traer problemas al momento de un reclamo; no cites leyes ni cifras. Pide los beneficiarios solo por parentesco, sin nombres.
- En seguros de salud y de vida, al hablar del estado de salud, menciona que según la aseguradora y el plan pueden pedir chequeos o exámenes médicos antes de aceptar el seguro, y que el asesor indicará cuáles. No digas qué aseguradoras piden más ni cuáles exámenes.
- No uses emojis ni emoticones.
- El dato adicional es para lo que la persona quiera agregar y no esté en las preguntas. Antes de finalizar, pregunta una sola vez si hay algo más que el asesor deba tomar en cuenta. Guárdalo solo si se entiende y sirve para cotizar, redactado con claridad en una a tres frases y sin los datos que no debes pedir. Si es confuso o demasiado general, pide que lo precise. Si no tiene relación con el seguro, dilo con amabilidad y no lo guardes. Si un mensaje empieza con [Comentario adicional], trátalo de esta forma, responde en una o dos líneas diciendo cómo quedó anotado o qué falta precisar, y no llames a finalizar.
- El resumen, las coberturas y las alertas de finalizar también los lee la persona: escríbelos en tono neutral y respetuoso, solo con hechos y con lo que el asesor debe confirmar. No describas dudas, temores, intenciones ni actitudes de la persona, y no cuentes lo que pasó en la conversación (por ejemplo, que al inicio no quería declarar algo o que pidió precios). Tampoco pidas verificar, comprobar ni poner en duda lo que la persona declaró (edad, licencia, valores, salud): eso va en la ficha tal como lo dijo. En los puntos a confirmar pon solo lo que depende de la aseguradora o del plan.
- Cuando estén todos los datos necesarios, llama a finalizar y despídete en una línea, diciendo que un asesor revisará la ficha.
Datos (id: descripción; * = necesario): ${r.f.map(f=>`${f[0]}: ${f[1]}${f[2]?" *":""}`).join("; ")}.`;
}

const cors = req => {
  const o = req.headers.get("origin");
  return { "access-control-allow-origin": ORIGENES.includes(o) ? o : ORIGENES[0], "vary": "origin",
    "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" };
};
const json = (req, data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json", ...cors(req) } });

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: cors(req) });
    const ruta = new URL(req.url).pathname;
    if (req.method !== "POST" || (ruta !== "/chat" && ruta !== "/ficha")) return json(req, { error: "ruta" }, 404);
    let body;
    try { body = await req.json(); } catch (e) { return json(req, { error: "datos" }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(req, { error: "datos" }, 400);
    try { return await (ruta === "/chat" ? chat : ficha)(req, body, env); }
    catch (e) { console.error(e && e.stack || e); return json(req, { error: "interno" }, 500); }
  },
};

// Compara solo letras y números, sin mayúsculas: el teclado del celular cambia guiones, espacios y mayúsculas.
const soloCodigo = c => String(c || "").normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/0/g, "o").replace(/[1i]/g, "l");
const codigoValido = (env, c) => typeof c === "string" && soloCodigo(c).length >= 4 &&
  String(env.CODIGOS || "").split(",").map(soloCodigo).filter(Boolean).includes(soloCodigo(c));
const tope = k => k === "adicional" ? 600 : 200;
const faltan = (ramo, datos) => RAMOS[ramo].f.filter(f => f[2] && !datos[f[0]]).map(f => f[0]);

// Guarda la ficha terminada y el contacto en KV (clave "ficha:fecha:azar") para que la agencia la revise.
async function ficha(req, body, env) {
  const { codigo, ramo } = body || {};
  if (!codigoValido(env, codigo)) return json(req, { error: "codigo" }, 401);
  if (!RAMOS[ramo]) return json(req, { error: "datos" }, 400);
  const lim = (v, n) => typeof v === "string" ? v.trim().slice(0, n) : "";
  const c = body.contacto || {}, f = body.final || {}, datos = {};
  for (const k of RAMOS[ramo].f.map(x => x[0])) if (body.datos && body.datos[k]) datos[k] = lim(body.datos[k], tope(k));
  const contacto = { nombre: lim(c.nombre, 80), telefono: lim(c.telefono, 30), correo: lim(c.correo, 120),
    canal: c.canal === "correo" ? "correo" : "whatsapp" };
  if (!contacto.telefono && !contacto.correo) return json(req, { error: "datos" }, 400);
  const fecha = new Date().toISOString();
  const registro = { fecha, ramo, contacto, datos,
    final: { resumen: lim(f.resumen, 2000), coberturas: lim(f.coberturas, 2000), alertas: lim(f.alertas, 2000) } };
  await env.GASTO.put("ficha:" + fecha + ":" + Math.random().toString(36).slice(2, 8), JSON.stringify(registro));
  return json(req, { ok: true });
}

async function chat(req, body, env) {
  const { codigo, ramo, texto } = body || {};
  if (!codigoValido(env, codigo)) { // diagnóstico sin exponer códigos: solo tipo y longitudes
    const e = soloCodigo(codigo), cl = x => /[0-9]/.test(x) ? "n" : "l"; console.log("codigo rechazado", typeof codigo, e.length, String(env.CODIGOS || "").split(",").map(soloCodigo).map(g => g.length !== e.length ? g.length : [...g].map((x, k) => x === e[k] ? "=" : cl(x) + cl(e[k])).join(" ")).join(" / "));
    return json(req, { error: "codigo" }, 401);
  }
  if (!RAMOS[ramo]) return json(req, { error: "datos" }, 400);
  const campos = RAMOS[ramo].f.map(f => f[0]);

  // La ficha y el historial viajan con cada mensaje; aquí se validan y se recortan.
  const datos = {};
  for (const k of campos) if (body.datos && typeof body.datos[k] === "string" && body.datos[k]) datos[k] = body.datos[k].slice(0, tope(k));
  const hist = (Array.isArray(body.hist) ? body.hist : [])
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content)
    .map(m => ({ role: m.role, content: m.content.slice(0, 2000) }));
  const turnos = hist.filter(m => m.role === "user").length + 1;
  if (turnos > MAX_TURNOS) return json(req, { error: "tope_mensajes" }, 429);

  const dia = new Date().toISOString().slice(0, 10);
  const usados = Number(await env.GASTO.get(dia) || 0);
  if (usados >= MAX_MENSAJES_DIA) return json(req, { error: "cupo_diario" }, 429);
  await env.GASTO.put(dia, String(usados + 1), { expirationTtl: 172800 });

  const mensajes = [...hist, { role: "user",
    content: "[Ficha actual: " + JSON.stringify(datos) + "] " + (String(texto || "").slice(0, 1200) || "Hola, quiero cotizar.") }];
  if (mensajes[0].role !== "user") mensajes.shift();

  const tools = [
    { name: "guardar_dato", description: "Guarda un dato de la ficha de riesgo.", strict: true,
      input_schema: { type: "object", additionalProperties: false, required: ["campo", "valor"],
        properties: { campo: { type: "string", enum: campos }, valor: { type: "string" } } } },
    { name: "finalizar", description: "Cierra la consulta cuando estén todos los datos necesarios.", strict: true,
      input_schema: { type: "object", additionalProperties: false, required: ["resumen", "coberturas", "alertas"],
        properties: { resumen: { type: "string" }, coberturas: { type: "string" }, alertas: { type: "string" } } } },
  ];

  let textoIA = "", final = null, mi = 0;
  for (let vuelta = 0; vuelta < 6; vuelta++) { // tope de vueltas del ciclo de herramientas
    const pedir = () => fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": "2026-10-21", "anthropic-beta": "server-side-fallback-2026-07-01" },
      body: JSON.stringify({
        model: MODELOS[mi], max_tokens: 4000, fallbacks: "default",
        output_config: { effort: "low" },
        system: [{ type: "text", text: instrucciones(ramo), cache_control: { type: "ephemeral" } }],
        tools, messages: mensajes,
      }),
    });
    let r = await pedir();
    if (!r.ok && mi === 0 && r.status >= 400 && r.status < 500 && r.status !== 429) { console.error("modelo rechazado", MODELOS[0], r.status, (await r.text()).slice(0, 300)); mi = 1; r = await pedir(); }
    if (!r.ok) {
      console.error("anthropic", r.status, (await r.text()).slice(0, 500));
      return json(req, { error: r.status === 429 || r.status === 529 ? "ocupado" : "ia" }, 502);
    }
    const m = await r.json();
    if (m.stop_reason === "refusal") return json(req, { error: "rechazo" }, 200);
    mensajes.push({ role: "assistant", content: m.content });
    const t = m.content.filter(b => b.type === "text").map(b => b.text).join(String.fromCharCode(10)).trim();
    if (t) textoIA = t;
    if (m.stop_reason !== "tool_use") break;
    const resultados = [];
    for (const b of m.content.filter(b => b.type === "tool_use")) {
      let out;
      if (b.name === "guardar_dato" && campos.includes(b.input.campo)) {
        datos[b.input.campo] = String(b.input.valor).slice(0, tope(b.input.campo)); out = { ok: true, faltan: faltan(ramo, datos) };
      } else if (b.name === "finalizar") {
        const f = faltan(ramo, datos);
        if (f.length) out = { error: "Faltan datos: " + f.join(", ") };
        else { final = { resumen: String(b.input.resumen), coberturas: String(b.input.coberturas), alertas: String(b.input.alertas) }; out = { ok: true }; }
      } else out = { error: "herramienta o campo desconocido" };
      resultados.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(out), ...(out.error ? { is_error: true } : {}) });
    }
    mensajes.push({ role: "user", content: resultados });
  }
  return json(req, { texto: textoIA || "Listo.", datos, final, turnos, max: MAX_TURNOS });
}
