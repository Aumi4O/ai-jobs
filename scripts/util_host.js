export function hostOf(u){ try{ return new URL(u).hostname; } catch { return ''; } }



