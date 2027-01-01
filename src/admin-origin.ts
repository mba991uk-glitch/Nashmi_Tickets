// An installed storefront covers its entire origin. A separate origin avoids Chrome's
// nested-PWA install suppression without changing the existing storefront manifest.
export const ADMIN_HOST="admin.nashmitickets.com";
export const STOREFRONT_HOST="nashmitickets.com";
export function adminOriginRedirect(url:URL,method:string):URL|null{
 if(method!=="GET"&&method!=="HEAD")return null;
 if(url.hostname===STOREFRONT_HOST&&(url.pathname==="/admin"||url.pathname==="/admin/")){
  return new URL("/admin"+url.search,"https://"+ADMIN_HOST);
 }
 if(url.hostname===ADMIN_HOST&&url.pathname==="/")return new URL("/admin"+url.search,"https://"+ADMIN_HOST);
 return null;
}
