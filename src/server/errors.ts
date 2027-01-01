export class AppError extends Error {
 constructor(public code:string,public status=400){super(code);}
}
export function errorResponse(error:unknown) {
 if(error instanceof AppError)return Response.json({error:error.code},{status:error.status,headers:{"Cache-Control":"no-store"}});
 // Never log provider payloads, user details, credentials or exception strings.
 console.error("request_failed");
 return Response.json({error:"UNAVAILABLE"},{status:503,headers:{"Cache-Control":"no-store"}});
}
