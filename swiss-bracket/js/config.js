// Fill these in after creating your Supabase project (Project Settings → API).
// Leave them empty to run in DEMO mode: data is kept in this browser's localStorage.
export const SUPABASE_URL = 'https://cyndyxzuatfxfcxksgeo.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_ScflOkyhj490u_gGePHj5w_s69Uu84z';

// Which stage row this page shows / edits. Make "stage-2" etc. later for other stages.
export const STAGE_ID = new URLSearchParams(location.search).get('stage') || 'stage-1';
