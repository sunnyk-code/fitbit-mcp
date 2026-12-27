// Bindings and secrets available to the Worker. Regenerate with `npm run cf-typegen` if you add bindings.
interface Env {
	OWNER_EMAIL: string;
	OAUTH_KV: KVNamespace;
	GOOGLE_CLIENT_ID: string;
	GOOGLE_CLIENT_SECRET: string;
	COOKIE_ENCRYPTION_KEY: string;
}
