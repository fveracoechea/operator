# `import/no-namespace`

- Confirm whether the package gives named exports.
  When it does not, the namespace API is required: disable the rule with a comment that says why.
- Destructure every value and type you use.
  When a name is generic, or collides with an existing value, alias the import to a name that reads better.
