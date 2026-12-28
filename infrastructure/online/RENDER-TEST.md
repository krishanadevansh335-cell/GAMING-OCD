# Free Render evaluation

The root `render.yaml` describes two free Docker web services and one free PostgreSQL database. It selects the `NEEL` branch, disables automatic deploys and generates a shared revocation secret. It does not create resources by itself.

## Before creating a Blueprint

The current changes are local. Render can only build code available in the connected Git repository. A separate approval is required to commit and push the NEEL changes. Confirm the target repository and branch before doing so.

Check the Render workspace for an existing free Postgres database. Free Postgres expires 30 days after creation and has no managed backups. Free web services spin down when idle. The two services share the workspace's 750 free instance hours per month. Bandwidth and build usage have separate limits and can incur charges when a payment method is configured. Review the workspace spend limit and billing settings first.

## When deployment is approved

1. Connect the approved repository to Render and choose **New Blueprint**. Select the `NEEL` branch and `render.yaml`.
2. Review the resource preview. Confirm both web services and the database show **Free**. Stop if any paid resource is proposed.
3. Enter the LiveKit Cloud URL, API key and API secret in Render's secret prompts. Keep the secret private. Do not paste it into chat or Git.
4. Apply only after reviewing the plan. Wait for `/v1/health` on the communication service and `/health` on the voice service to return success. Check logs for migration or revocation-worker errors.
5. Use the two HTTPS service URLs to build the NEEL desktop client as described in `services/voice-token/NEEL-ONLINE-CLIENT.md`. Set `GCC_COMMUNICATION_URL` to the communication URL and `GCC_VOICE_SERVICE_URL` to the voice URL before compiling.
6. Test two accounts on different networks. Check voice, screen sharing with sound, mute/deafen, reconnect and room removal. Free hosting can have cold starts. Check the Render and LiveKit usage dashboards.

This is a temporary evaluation setup. Before public use, configure trusted edge rate limits, durable backups, monitoring and an always-on hosting plan with separate approval. Free services can sleep, including the revocation worker, so prompt revocation is not guaranteed during the evaluation.

See [Render free limits](https://render.com/docs/free) and the [Blueprint reference](https://render.com/docs/blueprint-spec).
