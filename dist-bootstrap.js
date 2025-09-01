import 'dotenv/config';
(async ()=>{
  try{
    const mod = await import('./dist/main.js');
    if (typeof mod.main === 'function') {
      await mod.main();
    }
  }catch(e){
    console.error(e);
    process.exit(1);
  }
})();
