export const currencies=["JOD","USD","EUR","SAR","AED","KWD","QAR","BHD","OMR","EGP","GBP","TRY","CAD","AUD","CHF"] as const;
export type Currency= typeof currencies[number];
export type Money={amount:number;currency:string};
export function decimals(code:string){return ["JOD","KWD","BHD","OMR"].includes(code)?3:2}
export function minor(amount:number,code:string){if(!Number.isFinite(amount)||amount<0)throw new Error("INVALID_PRICE");return Math.round((amount+Number.EPSILON)*10**decimals(code))}
export function round(amount:number,code:string){return minor(amount,code)/10**decimals(code)}
export function convert(m:Money, target:string,rates:Record<string,number>):Money{
 if(m.currency===target)return m;
 if(!(rates[m.currency]>0&&rates[target]>0))throw new Error("FX_UNAVAILABLE");
 return {amount:round(m.amount/rates[m.currency]*rates[target],target),currency:target};
}
export function markup(net:Money,percent:number):Money{
 if(percent<0||percent>50||!Number.isFinite(percent))throw new Error("INVALID_MARKUP");
 return {currency:net.currency,amount:Math.round(minor(net.amount,net.currency)*(1+percent/100))/10**decimals(net.currency)};
}
export function sameMoney(a:Money,b:Money){return a.currency===b.currency&&minor(a.amount,a.currency)===minor(b.amount,b.currency)}
