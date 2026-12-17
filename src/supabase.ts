import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabase = url && key && /^https:\/\//.test(url) && !url.includes('YOUR_PROJECT') && !key.includes('YOUR_PUBLISHABLE_KEY')
  ? createClient(url, key)
  : null;
