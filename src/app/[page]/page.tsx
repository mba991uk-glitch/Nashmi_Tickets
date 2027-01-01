import {config} from "@/config/env";
import {notFound} from "next/navigation";
import {Site} from "@/components/Site";
import {Access} from "@/components/Access";
import {pages,type Page} from "@/translations";
import {previewAuthorized} from "@/server/security/session";
export const dynamic="force-dynamic";
export default async function PublicPage({params}:{params:Promise<{page:string}>}){const {page}=await params;if(!pages.includes(page as any))notFound();return await previewAuthorized()?<Site page={page as Page} sandbox={config().sandbox}/>:<Access/>}

