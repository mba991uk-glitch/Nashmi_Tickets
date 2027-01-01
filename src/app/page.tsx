import {config} from "@/config/env";
import {Site} from "@/components/Site";
import {Access} from "@/components/Access";
import {previewAuthorized} from "@/server/security/session";
export const dynamic="force-dynamic";
export default async function Home(){return await previewAuthorized()?<Site page="home" sandbox={config().sandbox}/>:<Access/>}

