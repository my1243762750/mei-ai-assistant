# Local Codex Provider Design

## Goal

Allow Mei AI Assistant to use the local CLIProxyAPI Codex account while clearly separating local and online providers.

## Design

- Add a built-in `local-codex` provider using `http://127.0.0.1:8317/v1/chat/completions`.
- Store its API key with the existing per-provider `localStorage` mechanism; never hardcode the key.
- Mark providers with `category: local` or `category: online`.
- Render provider category labels in the existing model menu.
- Keep the existing OpenAI-compatible streaming, compression, prompt optimization, image, and page-summary request paths unchanged.
- Use `gpt-5.4` as the initial model and expose the currently verified Codex model list.

## Error Handling

Existing request errors remain visible in the chat. A stopped local proxy produces the existing network error, while a missing key keeps the existing API-key prompt.

## Verification

- Assert the local provider configuration before and after implementation.
- Build the extension with `npm run build`.
- Verify the generated manifest retains localhost access.
