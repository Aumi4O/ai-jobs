import fs from 'fs';

export interface Profile {
  name: string;
  email: string;
  phone?: string;
  website?: string;
  resumePath?: string;
  headshotPath?: string;
}

export function loadProfile(): Profile {
  const p: Profile = {
    name: process.env.PROFILE_NAME || 'Applicant',
    email: process.env.PROFILE_EMAIL || process.env.SMTP_FROM || '',
    phone: process.env.PROFILE_PHONE,
    website: process.env.PROFILE_WEBSITE,
    resumePath: process.env.PROFILE_RESUME_PATH,
    headshotPath: process.env.PROFILE_HEADSHOT_PATH,
  };
  if (p.resumePath && !fs.existsSync(p.resumePath)) p.resumePath = undefined;
  if (p.headshotPath && !fs.existsSync(p.headshotPath)) p.headshotPath = undefined;
  return p;
}



