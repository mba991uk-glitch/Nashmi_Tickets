import {AsyncLocalStorage} from "node:async_hooks";
import {AppError} from "../errors";
export type MailboxBinding={fetch(input:Request):Promise<Response>};
const context=new AsyncLocalStorage<MailboxBinding|undefined>();
export function withMailbox<T>(binding:MailboxBinding|undefined,fn:()=>T):T{return context.run(binding,fn)}
export async function mailboxRequest(params:Record<string,string>,method="GET"){
 const binding=context.getStore(),token=process.env.MAIL_INBOUND_TOKEN;
 if(!binding||!token)throw new AppError("EMAIL_UNAVAILABLE",503);
 const url=new URL("https://nashmitickets.com/api/inbound-email");for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
 const response=await binding.fetch(new Request(url,{method,headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(20000)}));
 if(!response.ok)throw new AppError("EMAIL_UNAVAILABLE",503);
 return response;
}
