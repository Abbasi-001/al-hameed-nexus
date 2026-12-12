# AI setup (optional)

Al-Hameed Nexus works completely without AI. Nothing in the ERP needs an AI key. If you want the **AI Assistant**, you add your own provider after the first run. Nobody else (including whoever installs or hosts the software) needs to know your key.

## Add a provider
1. Sign in as Super Admin → **AI providers** → add a provider.
2. Choose the kind and type your own API key and the exact model name from the provider's documentation:

| Kind | Where the key comes from | Notes |
|---|---|---|
| Google Gemini | Google AI Studio | |
| OpenAI | platform.openai.com | |
| Anthropic Claude | console.anthropic.com | |
| OpenAI-compatible | the service you use (xAI Grok, NVIDIA, OpenRouter, DeepSeek, a local Ollama...) | Enter the **Base URL without `/v1`** (for example `https://api.x.ai`, `https://integrate.api.nvidia.com`, `https://openrouter.ai/api`) and the model name. Only services that speak the OpenAI chat-completions protocol work; this is not "any API". |

3. Press **Test connection**, then make it the default. Optionally set a daily call limit.

## How the key is protected
Encrypted on the server with AES-256-GCM using `NEXUS_ENCRYPTION_KEY` (from your private `.env`, never in the database, the repository or the ZIP). The database itself refuses a plaintext key. After saving, only a masked hint is shown; you can rotate the key but never read it back. Provider error messages are scrubbed of the key before they reach logs or the screen. Calls only go to public internet addresses (private/loopback addresses are blocked unless you deliberately set `NEXUS_AI_ALLOW_PRIVATE=true`, for example for a local Ollama).

## The AI Assistant
Page **AI Assistant** (Super Admin only). It can only read and answer; it cannot change anything in NEXUS.
- Each question sends your question, up to six earlier turns of the current chat, and (unless you untick *Include company summary*) a summary built by the server: project codes, names and money totals from posted entries, counts of pending approvals, tasks, leads, quotations, employees and clients, and names of low-stock materials.
- **Project and material names are sent as written.** If a project is named after a client, that name is shared with the provider. Client and employee records, phone numbers, emails, bank details, notes, site-update text and documents are never sent.
- After every answer, *What was shared* shows exactly what was sent.
- Chats are not stored. Only usage counts and an audit entry (without the question or answer) are kept. Limits: 1,000 characters per question, 30 questions per hour, one at a time, plus your provider's daily limit.
- Answers can be wrong. Check important numbers in Finance → Reports.

## What has and has not been verified
Provider calls are covered by automated tests with a faked transport and were exercised in the browser against a local mock server and a deliberately invalid Gemini key (safe error shown). **A real answer from a real provider has not been verified**; that needs your own key. Try a simple question first, then check the numbers.