export const roles=["owner","operations","finance","content","viewer"] as const;
export type AdminRole=typeof roles[number];
export type AdminPermission="overview"|"bookings"|"customers"|"payments"|"operations"|"finance"|"content"|"settings"|"staff"|"audit"|"email";
const rolePermissions:Record<AdminRole,AdminPermission[]>={
 owner:["overview","bookings","customers","payments","operations","finance","content","settings","staff","audit","email"],
 operations:["overview","bookings","customers","payments","operations","email"],
 finance:["overview","bookings","payments","finance"],
 content:["overview","content"],
 viewer:["overview","bookings"]
};
export function can(role:AdminRole,p:AdminPermission){return rolePermissions[role]?.includes(p)??false}
export function permissions(role:AdminRole){return rolePermissions[role]??[]}
