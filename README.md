# Explicador de PRs
Un agente hecho con [AgentField](https://github.com/Agent-Field/agentfield) y su SDK de TypeScript. Le pasas el enlace de un pull request público de GitHub y te devuelve, en español sencillo, qué cambia, por qué importa, cuáles son los archivos clave, qué riesgos tiene y qué conviene probar antes de aprobarlo.
![Ejecución del Explicador de PRs en el panel de AgentField](docs/panel-pr-1269.svg)
Así se ve una ejecución real en el panel de AgentField, con el PR #1269 del propio AgentField: los cuatro pasos, cuánto tardó cada uno y la explicación que escribió Gemini.
## Cómo está armado
El agente `explicador-prs` tiene cuatro pasos. Cada uno queda registrado en el panel de AgentField, así que se puede ver qué pasó, cuánto tardó y qué devolvió cada parte.
- `obtener_pr`: lee el PR con la API pública de GitHub (título, descripción, archivos, cambios, comentarios y revisiones). Si el cambio es muy grande, lo recorta para no mandarle de más al modelo.
- `resumir`: explica qué cambia y por qué importa.
- `revisar_riesgos`: busca riesgos y propone qué probar.
- `explicar_pr`: recibe el enlace y llama a los otros tres. Resumen y riesgos corren al mismo tiempo.
Usa Gemini por defecto. También funciona con OpenAI, y tiene un modo simulado (`MOCK_LLM=1`) para probarlo sin ninguna clave.
## Qué necesitas
- Node.js 18 o más nuevo.
- El control plane de AgentField, versión v0.1.147 (con la que se probó). En la [página de versiones](https://github.com/Agent-Field/agentfield/releases) están los ejecutables de Linux y macOS.
- Una clave de Gemini, que sacas gratis en Google AI Studio. Para el modo simulado no hace falta.
## Correrlo en Windows
Hoy AgentField no publica un ejecutable de consola para Windows (en las versiones solo está el instalador de la app de escritorio), y el instalador `install.ps1` busca un archivo `agentfield-windows-amd64.exe` que no existe. Lo más simple es correr todo dentro de WSL (Ubuntu):
1. En PowerShell como administrador: `wsl --install -d Ubuntu` y reinicia si te lo pide.
2. Abre Ubuntu, instala Node (por ejemplo con `nvm install 22`) y baja el control plane:
   `curl -LO https://github.com/Agent-Field/agentfield/releases/download/v0.1.147/agentfield-linux-amd64 && chmod +x agentfield-linux-amd64`
3. Arráncalo: `./agentfield-linux-amd64 server`. El panel queda en http://localhost:8080/ui y lo puedes abrir desde el navegador de Windows.
4. En otra ventana de Ubuntu, dentro de esta carpeta (puedes clonarla en WSL o entrar a la de Windows con `cd /mnt/c/...`):
   `npm install`
   `cp .env.example .env` y pega tu clave en `GEMINI_API_KEY`.
5. Arranca el agente: `npm start`
6. En una tercera ventana: `npm run explicar -- https://github.com/Agent-Field/agentfield/pull/1269`
7. En http://localhost:8080/ui entra a Runs y abre la ejecución para ver los cuatro pasos.
Para probar sin clave, en el paso 5 usa `MOCK_LLM=1 npm start`.
## Correrlo en macOS o Linux
Baja el ejecutable de tu sistema, arráncalo con `./agentfield-<sistema> server` y sigue desde el paso 4.
## También se puede llamar directo al control plane
`curl -X POST http://localhost:8080/api/v1/execute/explicador-prs.explicar_pr -H "Content-Type: application/json" -d "{\"input\": {\"url\": \"https://github.com/Blandskron/KronDocs/pull/141\"}}"`
## Ejemplos
En la carpeta `salidas/` hay resultados reales de Gemini con dos PRs: [AgentField #1269](salidas/pr-1269-gemini-v2.txt) y [KronDocs #141](salidas/pr-141-gemini-v2.txt). También están las versiones en modo simulado, que empiezan con "[Simulado]" porque no las escribió ninguna IA, solo se arman con los datos del PR.
Escogí esos dos porque son míos: el #1269 es un arreglo que me fusionaron en el SDK de TypeScript de AgentField, el mismo SDK con el que está hecho este agente.
## Pruebas
`npm test` corre las pruebas (lectura del enlace, recorte de cambios, lectura de GitHub con respuestas falsas y modo simulado). `npm run typecheck` revisa los tipos.
## Límites
- Solo PRs públicos, salvo que pongas un `GITHUB_TOKEN` con acceso.
- Lee hasta 100 archivos por PR y recorta los cambios muy largos; el resultado lo avisa.
- La explicación la escribe un modelo de IA: sirve para entender rápido un PR, no reemplaza revisarlo.
- El nivel de riesgo (bajo, medio o alto) lo decide el modelo y puede cambiar de una corrida a otra con el mismo PR. Con el #141 salió medio una vez y alto otra.
- Lee la descripción, los cambios, los comentarios y las revisiones del PR (sin los bots). Si un mantenedor ya probó algo que la descripción daba como pendiente, la explicación lo tiene en cuenta. Los comentarios largos se recortan.
- Usa `gemini-3.5-flash` por defecto. Cada paso con IA tarda entre 20 segundos y 2 minutos, según qué tan ocupado esté Gemini. Puedes cambiar el modelo con `LLM_MODEL`.
- El control plane corta una ejecución a los 90 segundos. Si te pasa, arráncalo con más tiempo: `AGENTFIELD_AGENT_CALL_TIMEOUT=180s ./agentfield-linux-amd64 server`.
- `GEMINI_BASE_URL` es opcional, por si quieres que las llamadas pasen por un proxy propio. Si no la pones, va directo a Google.
