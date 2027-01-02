import {withMailbox,type MailboxBinding} from "./server/support/mailbox";
import {syncSupportInbox,retrySupportReplies} from "./server/support/service";
import {retryDueEmails} from "./server/email/send";
import {processDocumentJobs,sendTravelReminders,recoverNewNotifications} from "./server/documents/jobs";
import handler from "vinext/server/fetch-handler";
import {adminOriginRedirect} from "./admin-origin";
import {reconcileDueBookings} from "./server/booking/service";
import {retryProviderUpdates} from "./server/booking/provider-updates";
import {reconcileDueCancellations} from "./server/booking/cancellation";
import {pruneExpiredRecords} from "./server/maintenance";
export default {
 ...handler,
 async fetch(request:Request,env:{ASSETS:{fetch(request:Request):Promise<Response>};MAILBOX_SERVICE?:MailboxBinding},ctx:Parameters<typeof handler.fetch>[2]){
  // Resolve versioned Vite assets against this Worker deployment on every hostname.
  const url=new URL(request.url);
  const redirect=adminOriginRedirect(url,request.method);
  if(redirect)return new Response(null,{status:302,headers:{Location:redirect.href,"Cache-Control":"no-store"}});
  if((request.method==="GET"||request.method==="HEAD")&&(url.pathname.startsWith("/_next/static/")||url.pathname.startsWith("/nt-assets/_next/static/"))){
   if(url.pathname.startsWith("/_next/static/"))url.pathname="/nt-assets"+url.pathname;
   return env.ASSETS.fetch(new Request(url,request));
  }
  return withMailbox(env.MAILBOX_SERVICE,()=>handler.fetch(request,env,ctx));
 },
 async scheduled(_controller:unknown,env:{MAILBOX_SERVICE?:MailboxBinding}){const jobs=await Promise.allSettled([reconcileDueCancellations(),reconcileDueBookings(),retryProviderUpdates(),retryDueEmails(),processDocumentJobs(),sendTravelReminders(),recoverNewNotifications(),pruneExpiredRecords(),withMailbox(env?.MAILBOX_SERVICE,async()=>syncSupportInbox()),retrySupportReplies()]);for(const job of jobs)if(job.status==="rejected")console.warn("scheduled_operation_failed")},
};
