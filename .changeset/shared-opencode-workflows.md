---
'@fveracoechea/operator': major
---

Local Workflows now use the running OpenCode service's resolved model and existing provider sign-in. Update the Operator CLI and OpenCode plugin together. CI keeps its embedded host and API-key default.

To keep the previous local behavior, configure the CLI and OpenCode tool subprocesses with:

```sh
export OPERATOR_MODEL_SOURCE=subscription
```

See [OpenCode model selection](../docs/opencode-setup.md#model-selection) for both paths.
