// Cloudflare Worker del cotizador guiado.
// Guarda lo que no puede ser público: la clave de Anthropic (de la cuenta de Carlo) y el token de Payphone de la agencia.
// Secretos (wrangler secret put): ANTHROPIC_API_KEY, PAYPHONE_TOKEN
// KV: SESIONES (consultas pagadas y su ficha), GASTO (contador diario)
import Anthropic from "@anthropic-ai/sdk";
import { RAMOS, instrucciones } from "./ramos.js";

const MODELO = "claude-opus-5-5";
const MAX_TURNOS = 30;              // mensajes por consulta pagada
const MAX_CONSULTAS_DIA = 200;      // tope global: ninguna falla puede gastar más que esto al día
const ORIGEN = "https://cotizador.ejemplo.ec"; // dominio definitivo, cuando exista

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json", "access-control-allow-origin": ORIGEN },
});

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: {
      "access-control-allow-origin": ORIGEN, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type" } });
    if (req.method !== "POST") return json({ error: "metodo" }, 405);
    try {
      if (url.pathname === "/pago/confirmar") return await confirmarPago(await req.json(), env);
      if (url.pathname === "/chat") return await chat(await req.json(), env);
      return json({ error: "ruta" }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: "interno" }, 500);
    }
  },
};

// 1) Payphone redirige a la web con ?id=...&clientTransactionId=...; la web lo manda aquí.
//    Solo si Payphone confirma la transacción como aprobada se abre una consulta.
async function confirmarPago({ id, clientTxId, ramo }, env) {
  if (!Number.isInteger(id) || typeof clientTxId !== "string" || !RAMOS[ramo]) return json({ error: "datos" }, 400);
  const previa = await env.SESIONES.get(`tx:${clientTxId}`);
  if (previa) return json({ sesion: previa }); // la misma transacción no abre dos consultas
  const r = await fetch("https://pay.payphonetodoesposible.com/api/button/V2/Confirm", {
    method: "POST",
    headers: { authorization: `Bearer ${env.PAYPHONE_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ id, clientTxId }),
  });
  const p = await r.json();
  // Payphone documenta 3 = aprobada, 2 = cancelada. Verificar el nombre exacto del campo en el sandbox.
  if (!(p.statusCode === 3 || p.transactionStatus === "Approved")) return json({ error: "pago_no_aprobado" }, 402);
  const dia = new Date().toISOString().slice(0, 10);
  const usadas = Number(await env.GASTO.get(dia) || 0);
  if (usadas >= MAX_CONSULTAS_DIA) return json({ error: "cupo_diario" }, 429); // el asesor atiende a mano
  await env.GASTO.put(dia, String(usadas + 1), { expirationTtl: 172800 });
  const sesion = crypto.randomUUID();
  await env.SESIONES.put(`s:${sesion}`, JSON.stringify({ ramo, datos: {}, hist: [], turnos: 0, pago: id }), { expirationTtl: 604800 });
  await env.SESIONES.put(`tx:${clientTxId}`, sesion, { expirationTtl: 604800 });
  return json({ sesion });
}

// 2) Cada mensaje de la persona. El Worker corre el ciclo de herramientas y guarda la ficha.
async function chat({ sesion, texto }, env) {
  const raw = typeof sesion === "string" && await env.SESIONES.get(`s:${sesion}`);
  if (!raw) return json({ error: "sesion" }, 401);
  const s = JSON.parse(raw);
  if (s.final) return json({ error: "cerrada" }, 409);
  if (s.turnos >= MAX_TURNOS) return json({ error: "tope_mensajes" }, 429);
  s.turnos++;
  // La ficha actual va dentro del mensaje y se guarda tal cual: el historial solo crece, nunca se reescribe.
  s.hist.push({ role: "user", content: `[Ficha actual: ${JSON.stringify(s.datos)}]\n${String(texto || "").slice(0, 800) || "Hola, quiero cotizar."}` });

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  const campos = RAMOS[s.ramo].f.map(f => f[0]);
  const tools = [
    { name: "guardar_dato", description: "Guarda un dato de la ficha de riesgo.", strict: true,
      input_schema: { type: "object", additionalProperties: false, required: ["campo", "valor"],
        properties: { campo: { type: "string", enum: campos }, valor: { type: "string" } } } },
    { name: "finalizar", description: "Cierra la consulta cuando estén todos los datos necesarios.", strict: true,
      input_schema: { type: "object", additionalProperties: false, required: ["resumen", "coberturas", "alertas"],
        properties: { resumen: { type: "string" }, coberturas: { type: "string" }, alertas: { type: "string" } } } },
  ];

  let texto_ia = "";
  for (let vuelta = 0; vuelta < 6; vuelta++) { // tope de vueltas del ciclo de herramientas
    const r = await client.beta.messages.create({
      model: MODELO, max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort: "low" },
      system: [{ type: "text", text: instrucciones(s.ramo), cache_control: { type: "ephemeral" } }],
      tools,
      messages: s.hist,
    });
    s.hist.push({ role: "assistant", content: r.content });
    texto_ia = r.content.filter(b => b.type === "text").map(b => b.text).join("\n") || texto_ia;
    if (r.stop_reason !== "tool_use") break;
    const resultados = [];
    for (const b of r.content.filter(b => b.type === "tool_use")) {
      let out;
      if (b.name === "guardar_dato") { s.datos[b.input.campo] = String(b.input.valor).slice(0, 200); out = { ok: true, faltan: faltan(s) }; }
      else if (b.name === "finalizar") {
        if (faltan(s).length) out = { error: "Faltan datos: " + faltan(s).join(", ") };
        else { s.final = b.input; out = { ok: true }; }
      }
      resultados.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(out), ...(out.error ? { is_error: true } : {}) });
    }
    s.hist.push({ role: "user", content: resultados });
  }
  await env.SESIONES.put(`s:${sesion}`, JSON.stringify(s), { expirationTtl: 604800 });
  // Si s.final existe, aquí se envía la ficha al correo o CRM de la agencia para la revisión del asesor (paso humano obligatorio).
  return json({ texto: texto_ia, datos: s.datos, final: s.final || null, turnos: s.turnos, max: MAX_TURNOS });
}
const faltan = s => RAMOS[s.ramo].f.filter(f => f[2] && !s.datos[f[0]]).map(f => f[0]);
