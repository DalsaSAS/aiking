/**
 * Configurazione Supabase Cloud per Bclimb.
 * Inserisci Project URL e Publishable / anon public key da:
 * Supabase Dashboard -> Project Settings -> Data API / API Keys.
 * (NON inserire mai la service_role / secret key nell'app!)
 */
export const SUPABASE_URL = 'https://rhbrlvyrfwgjkkhgkyui.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable__f_EY31UYCnWE2h_ckSmMg_HE0Ho2Zl';
export const PHOTO_IMPORT_API_BASE_URL = 'https://aiking.expo.app';

export function isCloudConfigured(): boolean {
  return (
    SUPABASE_URL.trim().startsWith('https://') &&
    SUPABASE_ANON_KEY.trim().length > 10
  );
}
