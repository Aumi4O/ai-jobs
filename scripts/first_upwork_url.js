import fs from 'fs';

function main(){
  try{
    const s = fs.readFileSync('data/upwork_mail_scored.json','utf8');
    const arr = JSON.parse(s);
    const it = (arr||[]).find(x => x && x.url);
    process.stdout.write(it ? String(it.url) : '');
  }catch{
    process.stdout.write('');
  }
}

main();


