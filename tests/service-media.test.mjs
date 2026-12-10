import test from 'node:test';
import assert from 'node:assert/strict';
import { needsMaterialPickup, pickupFieldsForCreate } from '../src/utils/servicePickup.js';
import { fileName, fileType, floorPlanObjectName, isFloorPlanFile, isImageFile } from '../src/utils/filePresentation.js';

test('Pickup applies only to services and a real boolean flag', () => {
  assert.equal(needsMaterialPickup({project_type:'Service', material_pickup_required:true}),true);
  for (const value of [false, undefined, null, 'true']) assert.equal(needsMaterialPickup({project_type:'Service',material_pickup_required:value}),false);
  assert.equal(needsMaterialPickup({project_type:'Address',material_pickup_required:true}),false);
});
test('Older database preserves normal creation and refuses silent loss of pickup flag', async () => {
  assert.deepEqual(await pickupFieldsForCreate({}, {project_type:'Service'}),{});
  let checks = 0;
  const client = error => ({from(table){assert.equal(table,'addresses');return {select(field){assert.equal(field,'material_pickup_required');return {async limit(count){assert.equal(count,0);checks++;return {error};}};}};}});
  const values = {project_type:'Service',material_pickup_required:true};
  await assert.rejects(pickupFieldsForCreate(client({code:'42703'}),values),/Сервіс не створено/);
  assert.deepEqual(await pickupFieldsForCreate(client(null),values),{material_pickup_required:true});
  assert.equal(checks,2);
});
test('File previews recognize image extensions without exposing URL tokens as names', () => {
  assert.equal(fileName('https://example.test/sign/bucket/Room%20One.JPG?token=synthetic'),'Room One.JPG');
  for (const path of ['material-photos/test.jpg','https://example.test/photo.PNG?token=test','photo.avif','nested/photo%2Ewebp']) assert.equal(isImageFile(path),true);
  for (const path of ['', 'document.pdf', 'file.svg', 'document.pdf?name=photo.jpg']) assert.equal(isImageFile(path),false);
  assert.equal(fileName('bad%name.jpg'),'bad%name.jpg');
});


test('House plans use separate storage keys while preserving readable file types', () => {
  const pdf = floorPlanObjectName({ name: 'Main Floor.PDF', size: 42 });
  const image = floorPlanObjectName({ name: 'Second Floor.png', size: 32 });
  assert.equal(isFloorPlanFile(pdf), true);
  assert.equal(isFloorPlanFile('https://example.test/material-photos/' + image + '?token=synthetic'), true);
  assert.equal(isFloorPlanFile('material-photos/House Plan.pdf'), false);
  assert.equal(isFloorPlanFile('floor-plan-not-a-uuid__Floor.pdf'), false);
  assert.equal(fileName(pdf), 'Main_Floor.PDF');
  assert.equal(fileType(pdf), 'PDF');
  assert.equal(isImageFile(image), true);
  assert.notEqual(floorPlanObjectName({ name: 'Second Floor.png', size: 32 }), image);
  assert.throws(() => floorPlanObjectName({ name: 'notes.txt', size: 32 }), /PDF/);
  assert.throws(() => floorPlanObjectName({ name: 'empty.pdf', size: 0 }), /PDF/);
  assert.throws(() => floorPlanObjectName({ name: 'large.pdf', size: 20 * 1024 * 1024 + 1 }), /20/);
  assert.ok(isFloorPlanFile(floorPlanObjectName({ name: 'limit.pdf', size: 20 * 1024 * 1024 })));
});
