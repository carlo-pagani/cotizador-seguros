# Cotizador guiado de seguros (prototipo)

Producto que Carlo licencia por mes a agencias asesoras productoras de seguros en Ecuador.

## Flujo
1. La persona elige ramo (auto, salud, vida, hogar) y ve qué se le va a preguntar.
2. Acepta dos avisos (uso de IA con revisión humana; tratamiento de datos LOPDP, explícito para salud) y paga con Payphone.
3. Conversa con el asistente (Claude, vía el Worker) que arma la ficha de riesgo. Tope: 30 mensajes por consulta.
4. La ficha completa va a la agencia; un asesor con credencial la revisa, cotiza con aseguradoras y responde.

## Archivos
- `index.html`: prototipo navegable (pago simulado; la IA corre con la función de Claude del visor).
- `worker/worker.js`: Cloudflare Worker de producción. Guarda las claves, confirma el pago con Payphone y conversa con Claude.
- `worker/ramos.js`: preguntas por ramo e instrucciones del asistente (misma lista que la web).

## Controles de gasto de IA
- No hay conversación sin pago confirmado por Payphone (una transacción abre una sola consulta).
- 30 mensajes por consulta y 6 vueltas de herramientas por mensaje.
- Tope global de 200 consultas por día en el Worker.
- Límite mensual de gasto en un workspace propio de la Console de Anthropic (platform.claude.com/spending/spend-limits).

## Pendiente
- Cuenta Payphone Developer de la agencia (requiere RUC) y verificación del campo de estado en el sandbox.
- Dominio definitivo, KV de Cloudflare, secretos ANTHROPIC_API_KEY y PAYPHONE_TOKEN.
- Validar con la agencia las preguntas por ramo.
