import {test} from "node:test";
import assert from "node:assert/strict";
import {privateSchedule} from "../src/utils/privateSchedule.js";

test("restricted schedule preserves primary tasks, additional periods and pagination", async()=>{
  const data=[{task:{id:5,primary:true},periods:[]},{task:{id:6,primary:false},periods:[{id:1}]}];
  const client={rpc(name,args){
    assert.equal(name,"worker_schedule_private");
    assert.equal(args.target_person,3);
    return {order(k){assert.equal(k,"job_id");return {range(from){return {data:data.slice(from,from+1)}}}}};
  }};
  const result=await privateSchedule(client,3,true);
  assert.deepEqual(result.tasks,[data[0].task]);
  assert.equal(result.assignments[0].work_types.id,6);
  assert.deepEqual((await privateSchedule(client,3,false)).assignments,[]);
});
test("restricted schedule never retries against payment tables", async()=>{
 const client={rpc:()=>({order:()=>({range:()=>({error:new Error("denied")})})})};
 await assert.rejects(privateSchedule(client,3,true),/denied/);
});
