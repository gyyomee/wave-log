import { createSearchHandler } from './handler.js'
Deno.serve(createSearchHandler({env:(name:string)=>Deno.env.get(name)}))
