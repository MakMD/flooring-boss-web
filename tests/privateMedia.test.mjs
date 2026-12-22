import {test} from "node:test";
import assert from "node:assert/strict";

import {storageReference} from "../src/utils/storageReference.js";

test("private media handles both legacy URLs and new bucket keys",()=>{
 for(const bucket of ["builder_instruction","original-photos","worker-documents","worker-photos","address-files","material-photos"]){
   const origin="https://test.invalid";
   const path="folder/a b.jpg";
   assert.deepEqual(storageReference(bucket+"/"+path,"",origin),{bucket,path});
   assert.deepEqual(storageReference(origin+"/storage/v1/object/public/"+bucket+"/folder/a%20b.jpg","",origin),{bucket,path});
 }
});
