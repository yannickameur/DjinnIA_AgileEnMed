// Read-only discovery. Does not generate tokens; never prints credentials/errors.
import OpenAI from 'openai';
if(!process.env.OPENAI_API_KEY){console.error('Injectez OPENAI_API_KEY dans l’environnement serveur.');process.exit(1)}
try { const client=new OpenAI({apiKey:process.env.OPENAI_API_KEY,maxRetries:0});for await(const model of client.models.list())console.log(model.id); }
catch { console.error('Inventaire indisponible : vérifier les droits du projet OpenAI.');process.exitCode=1; }
