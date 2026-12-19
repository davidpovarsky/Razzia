# Tadazz project instructions

## Continuous Tadazz production releases

- Use the verified continuous-release workflow. Prepare a new generation alongside the live generations and promote only after readiness and compatibility checks pass.
- Deploy while rooms are active. Keep each room, its reconnects and late joins with its original generation until the room ends. Active rooms govern that generation's retirement. Successive releases can leave multiple generations serving.
- Preserve existing sign-ins, open editors and their assets, in-flight saves and uploads, and durable site data across promotion and rollback. Keep schema changes backward-compatible while versions overlap and give each background job a single owner.
- Run development, builds and QA on development-server. London serves production. Send backups directly to an authorized off-host destination and require verified restore evidence.
- Keep live traffic on its healthy generation whenever readiness, mixed-version acceptance or ingress continuity lacks proof. See [Tadazz working rules](docs/extensions/WORKING_RULES.md) for the full release sequence.
