# Google sign-in setup

The desktop app uses Google's OAuth 2.0 authorization code flow with PKCE. It opens the user's default browser, listens on a temporary loopback port, and sends the returned ID token to the communication API. The API verifies Google's signature, issuer, audience, expiry, and verified email before creating an ONYX LUNCHER session.

## Google Cloud Console

1. Open the project that owns the OAuth client ID used by ONYX LUNCHER.
2. Configure the OAuth consent screen with the app name, support email, and developer contact email. Add the `openid`, `email`, and `profile` scopes.
3. If the consent screen is in Testing, add the Google accounts that should be allowed to sign in under Test users.
4. Under **Clients**, create or confirm an OAuth client with application type **Desktop app**. The client ID should match the one in this repository.
5. Keep the client secret out of the app. Desktop clients are public clients and the app uses PKCE.

## Communication service

Set `GOOGLE_OAUTH_CLIENT_ID` on the communication service to the same client ID. The repository example is in `infrastructure/online/communication.env.example`. Deploy the updated communication service and its SQLx migration before distributing a desktop build with Google sign-in enabled.

Google-only accounts receive a generated launcher username. If a verified Google email matches an existing password account, the service links the Google subject to that account. Google sign-in does not reveal or store the user's Google password.

## Local development

Run the communication service with its normal database configuration and `GOOGLE_OAUTH_CLIENT_ID` value, then start the desktop app. In the sign-in dialog, choose **Continue with Google**. Google must allow the account through the consent-screen publishing mode or the Test users list.
