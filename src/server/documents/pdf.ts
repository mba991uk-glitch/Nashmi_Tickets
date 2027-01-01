import {PDFDocument,rgb,type PDFFont} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {fontBytes} from "./fonts";
import type {TravelDocument} from "./model";
const navy=rgb(.184,.231,.671),gold=rgb(.996,.749,.008),ink=rgb(.10,.15,.25),muted=rgb(.34,.40,.48);
export async function renderTravelPdf(doc:TravelDocument){
 const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);
 pdf.setTitle(doc.title);pdf.setAuthor("Nashmi Tickets");pdf.setSubject(doc.sandbox?"Sandbox test document":doc.subtitle);
 // Full static font embedding avoids a fontkit subset glyph-ID rendering bug.
 const fonts=await Promise.all(fontBytes.map(bytes=>pdf.embedFont(bytes,{subset:false})));
 const sets=fonts.map(f=>new Set(f.getCharacterSet()));
 // Preserve original names, never substitute missing glyphs with question marks.
 const fontFor=(text:string):PDFFont=>{const idx=sets.findIndex(set=>Array.from(text).every(c=>set.has(c.codePointAt(0)!)||c===" "));if(idx<0)throw new Error("DOCUMENT_FONT_UNAVAILABLE");return fonts[idx]};
 let page=pdf.addPage([595,842]),y=0;
 function write(text:string,x:number,top:number,size:number,color=ink){const font=fontFor(text);page.drawText(text,{x,y:842-top-size,size,font,color})}
 function lines(text:string,size:number,width:number){
  const out:string[]=[];let line="";
  for(const word of text.split(/\s+/)){const next=line?line+" "+word:word;if(fontFor(next).widthOfTextAtSize(next,size)<=width){line=next;continue}if(line)out.push(line);line="";for(const ch of word){const n=line+ch;if(fontFor(n).widthOfTextAtSize(n,size)>width){out.push(line);line=ch}else line=n}}
  if(line)out.push(line);return out;
 }
 function start(){
  page.drawRectangle({x:0,y:742,width:595,height:100,color:navy});page.drawRectangle({x:0,y:737,width:595,height:5,color:gold});
  write("NASHMI TICKETS",38,27,23,rgb(1,1,1));write("nashmitickets.com",38,58,11,rgb(1,1,1));
  y=124;write(doc.title,38,y,23);y+=36;for(const l of lines(doc.subtitle,12,519)){write(l,38,y,12,muted);y+=17}
  if(doc.sandbox){write("SANDBOX TEST - NOT VALID FOR TRAVEL",38,y+8,12,navy);y+=28}y+=12;
 }
 function footer(){page.drawLine({start:{x:38,y:56},end:{x:557,y:56},thickness:1,color:rgb(.85,.88,.92)});write("NASHMI TICKETS  |  nashmitickets.com",38,803,10,muted);write("Page "+pdf.getPageCount(),492,803,10,muted)}
 function space(required:number){if(y+required>770){footer();page=pdf.addPage([595,842]);start()}}
 start();
 for(const field of doc.fields){
  const value=lines(field.value,12,321),labels=lines(field.label,10,172);
  const height=Math.max(value.length*17,labels.length*15)+15;
  space(height);
  page.drawLine({start:{x:38,y:842-y-2},end:{x:557,y:842-y-2},thickness:.5,color:rgb(.9,.92,.95)});
  let ly=y+8;for(const l of labels){write(l,38,ly,10,muted);ly+=15}
  let vy=y+6;for(const l of value){write(l,230,vy,12);vy+=17}
  y+=height;
 }
 const notes=lines(doc.footnote,10,519);space(20+notes.length*15);for(const l of notes){write(l,38,y,10,muted);y+=15}footer();
 return pdf.save();
}
