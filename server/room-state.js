import {createPublicInfo} from './public-info.js';

const monitoredRooms=createPublicInfo();
export function inspectRoomState(model,{fetcher,requireAvailability}={}){
 return (fetcher?createPublicInfo({fetcher}):monitoredRooms).inspect(model,{requireAvailability});
}
export const inspectRoomGoal=model=>monitoredRooms.goal(model);
