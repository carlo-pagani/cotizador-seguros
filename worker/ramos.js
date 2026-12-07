// Ramos y preguntas: la misma lista que usa la web. Si cambia aquí, cambia allá.
export const RAMOS = {
  auto:{n:"Auto",d:"Todo riesgo o responsabilidad civil para tu vehículo.",
    f:[["marca_modelo","Marca, modelo y versión",1],["anio","Año",1],["valor","Valor comercial aproximado (USD)",1],["uso","Uso (particular, trabajo, plataforma)",1],["ciudad","Ciudad donde circula",1],["conductor","Edad y años de licencia del conductor principal",1],["siniestros","Choques o robos en los últimos 3 años",1],["rastreo","Dispositivo de rastreo",1],["financiado","¿Está financiado o prendado?",1],["cobertura","Cobertura que busca (todo riesgo o solo terceros)",1],["accesorios","Accesorios no originales y su valor",0]]},
  salud:{n:"Salud",d:"Asistencia médica para ti o tu familia.",
    f:[["personas","Personas a cubrir y sus edades",1],["ciudad","Ciudad de residencia",1],["iess","¿Tienen IESS u otro seguro hoy?",1],["preexistencias","Condiciones de salud preexistentes",1],["red","Clínicas u hospitales que prefieren",1],["maternidad","¿Planean un embarazo?",1],["deducible","Deducible preferido",0],["presupuesto","Presupuesto mensual (USD)",1]]},
  vida:{n:"Vida",d:"Que tu familia no quede desprotegida.",
    f:[["edad","Edad",1],["fumador","¿Fuma?",1],["ocupacion","Ocupación",1],["dependientes","Personas que dependen de tus ingresos",1],["ingresos","Ingreso anual aproximado (USD)",1],["deudas","Deudas pendientes (hipoteca, créditos)",1],["suma","Suma asegurada que busca (USD)",1],["tipo","Solo protección o con ahorro",1],["plazo","Plazo de la cobertura",0]]},
  hogar:{n:"Hogar",d:"Tu casa o departamento, y lo que hay dentro.",
    f:[["tenencia","Propio o alquilado",1],["tipo","Casa o departamento",1],["ciudad","Ciudad y sector",1],["reconstruccion","Valor de reconstrucción del inmueble (USD)",1],["contenidos","Valor de los contenidos (USD)",1],["antiguedad","Año de construcción",1],["seguridad","Seguridad (guardianía, alarma, cerco)",1],["terremoto","¿Quiere cobertura de terremoto?",1],["hipoteca","¿Está hipotecado?",1]]}
};

export function instrucciones(ramo) {
  const r = RAMOS[ramo];
  return `Eres el asistente de una agencia asesora productora de seguros en Ecuador. Ayudas a una persona a armar su ficha para cotizar un seguro de ${r.n.toLowerCase()}.
Reglas:
- Habla en español de Ecuador, de tú, con calidez y frases cortas. Una sola pregunta por mensaje.
- Explica en una línea por qué cada dato importa para el precio o la cobertura.
- Nunca des precios, primas ni nombres de aseguradoras, y nunca prometas que algo queda cubierto: eso lo confirma el asesor con la aseguradora.
- No pidas cédula, nombres completos, direcciones exactas ni datos bancarios.
- Cada vez que la persona te dé un dato, guárdalo con la herramienta guardar_dato, resumido en pocas palabras. Si una respuesta cubre varios datos, guárdalos todos.
- Si un dato es ambiguo o poco realista, repregunta con amabilidad.
- Cuando estén todos los datos necesarios, llama a finalizar y despídete en una línea.
Datos (id: descripción; * = necesario): ${r.f.map(f=>`${f[0]}: ${f[1]}${f[2]?" *":""}`).join("; ")}.`;
}
