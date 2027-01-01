export const HOTEL_PAGE_SIZE=30;
export const HOTEL_MAX_OFFSET=270;
export type HotelParty={adults:number;rooms:number;childrenAges:number[];childRooms?:number[]};
export function hotelOccupancies(p:HotelParty){
 return Array.from({length:p.rooms},(_,i)=>({adults:Math.floor(p.adults/p.rooms)+(i<p.adults%p.rooms?1:0),children:p.childrenAges.filter((_,j)=>(p.childRooms?.[j]??1)===i+1)}));
}
export function hotelGuestRooms(p:HotelParty){
 return hotelOccupancies(p).flatMap((room,i)=>Array.from({length:room.adults+room.children.length},()=>i+1));
}
