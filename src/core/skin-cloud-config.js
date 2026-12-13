// Zick Launcher - configuração pública do catálogo de skins (Supabase).
//
// A chave abaixo é a "publishable key" do Supabase: ela é pública por design e
// só permite o que as regras de RLS autorizam. Nunca coloque aqui a chave
// secreta (service_role) nem o Client Secret do Discord.
const SUPABASE_URL = 'https://oajxyqfxtzgttaialzom.supabase.co';
const SUPABASE_KEY = 'sb_publishable_05zMiaI3w1PcmLONQyxq1A_wEkLUvE0';
const SUPABASE_HOST = new URL(SUPABASE_URL).hostname;

const STORAGE_BUCKET = 'skins';
const STORAGE_PUBLIC_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/`;

// O Discord/Supabase devolvem o login para este endereço local. Ele precisa
// estar cadastrado em Authentication > URL Configuration no Supabase.
const CALLBACK_PORT = 53682;
const CALLBACK_PATH = '/callback';
const REDIRECT_URL = `http://127.0.0.1:${CALLBACK_PORT}${CALLBACK_PATH}`;

/** Aceita apenas texturas servidas pelo bucket público do projeto. */
function isCloudTextureUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:'
      && url.hostname === SUPABASE_HOST
      && url.pathname.startsWith(`/storage/v1/object/public/${STORAGE_BUCKET}/`);
  } catch {
    return false;
  }
}

module.exports = {
  SUPABASE_URL,
  SUPABASE_KEY,
  SUPABASE_HOST,
  STORAGE_BUCKET,
  STORAGE_PUBLIC_PREFIX,
  CALLBACK_PORT,
  CALLBACK_PATH,
  REDIRECT_URL,
  isCloudTextureUrl
};
