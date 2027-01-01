"use client";
import type {Page} from "@/translations";
import {Preferences} from "./Preferences";
import {Shell} from "./Shell";
import {SearchExperience} from "./Search";
import {AccountPage} from "./Account";
import {BookingPage} from "./Bookings";
import {Info} from "./Info";
import {Admin} from "./Admin";
export function Site({page,sandbox=false}:{page:Page;sandbox?:boolean}){return <Preferences>{page==="admin"?<Admin/>:<Shell page={page} sandbox={sandbox}>{page==="home"?<SearchExperience home/>:page==="flights"||page==="hotels"||page==="adventures"?<SearchExperience initial={page}/>:page==="login"?<AccountPage/>:["my-bookings","payment-return"].includes(page)?<BookingPage paymentReturn={page==="payment-return"}/> :<Info page={page}/>}</Shell>}</Preferences>}

