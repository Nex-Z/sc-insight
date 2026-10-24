export function liveFailure(error,stage){
 if(stage==='database')return {status:503,code:'LIVE_DATABASE',retryable:true,error:'数据库连接暂时失败，请重试'};
 if(error.code==='ROOM_NOT_PUBLIC')return {status:409,code:error.code,retryable:false,error:'官网当前未提供可访问的公开直播，请稍后重试或前往官网'};
 if(error.code==='SOURCE_IDENTITY')return {status:422,code:error.code,retryable:false,error:'直播源与目标主播不匹配，请前往官网'};
 if(error.code==='SOURCE_UNSUPPORTED')return {status:422,code:error.code,retryable:false,error:'当前直播格式暂不支持，请前往官网'};
 return {status:502,code:error.stage==='probe'?'LIVE_PROBE_FAILED':'LIVE_SOURCE_FAILED',retryable:true,error:error.stage==='probe'?'直播媒体连接失败，请重试':'直播源请求或解析失败，请重试'};
}
