---
'@fveracoechea/operator': patch
---

`code-review --pr` reads the pull request over REST instead of GraphQL, so it runs where only GitHub's REST API is open, such as a Claude Code cloud session.
It asks who the viewer is only when it posts an approval or a change request as the developer, so CI's Actions and App tokens, which cannot read `GET user`, are never asked.
