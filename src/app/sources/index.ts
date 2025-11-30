import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
export interface SourceEntry{ name:string; submit:{ mode:'email'|'portal'|'platform'; to?:string[]; url?:string; proof_url?:string }; tags:string[]; kind?:string }
export interface Sources{ email_targets:SourceEntry[]; portals:SourceEntry[] }
export function loadSources():Sources{ const p=path.join(process.cwd(),'src/app/sources/sources.yaml'); const raw=fs.readFileSync(p,'utf8'); return yaml.load(raw) as Sources;}
