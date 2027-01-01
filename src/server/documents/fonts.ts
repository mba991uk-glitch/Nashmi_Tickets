import latin from "./font-data/latin";
import arabic from "./font-data/arabic";
export const fontBytes=[latin,arabic].map(x=>Buffer.from(x,"base64"));
