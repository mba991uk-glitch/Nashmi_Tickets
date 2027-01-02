import type {Metadata} from "next";
import {config} from "@/config/env";
import {Site} from "@/components/Site";
import {Access} from "@/components/Access";
import {previewAuthorized} from "@/server/security/session";

// A scoped manifest with a different identity allows both apps to coexist.
export const metadata:Metadata={
 title:"Nashmi Admin | مركز الإدارة",
 description:"Nashmi Tickets — secure administration",
 manifest:"/admin.webmanifest",
 appleWebApp:{capable:true,title:"Nashmi Admin",statusBarStyle:"default"},
 icons:{icon:"/admin-icon-192.png?v=2",apple:"/admin-icon-192.png?v=2"},
 robots:{index:false,follow:false},
};
export const dynamic="force-dynamic";
export default async function AdminPage(){return await previewAuthorized()?<Site page="admin" sandbox={config().sandbox}/>:<Access/>}
