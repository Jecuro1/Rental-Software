import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, articleImage, IMAGE_MAX_PX } from '../src/lib/images.js';

test('Bild verkleinern: längste Seite höchstens 1200 px, nie vergrößern', () => {
  assert.equal(IMAGE_MAX_PX, 1200);
  assert.deepEqual(fitSize(4000, 3000), [1200, 900]);
  assert.deepEqual(fitSize(1000, 3000), [400, 1200]);
  assert.deepEqual(fitSize(800, 600), [800, 600]);
});

test('Artikel ohne eigenes Bild zeigt das Modellbild', () => {
  assert.equal(articleImage({ image: 'a.jpg', model_image: 'm.jpg' }), 'a.jpg');
  assert.equal(articleImage({ image: null, model_image: 'm.jpg' }), 'm.jpg');
  assert.equal(articleImage({}), null);
});
