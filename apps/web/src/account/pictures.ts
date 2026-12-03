/** The pictures of picture passwords, by ID. */
import type { PictureId } from '@edulab/protocol';
import appleUrl from '../assets/pictures/apple.svg';
import beeUrl from '../assets/pictures/bee.svg';
import bikeUrl from '../assets/pictures/bike.svg';
import boatUrl from '../assets/pictures/boat.svg';
import carUrl from '../assets/pictures/car.svg';
import carrotUrl from '../assets/pictures/carrot.svg';
import catUrl from '../assets/pictures/cat.svg';
import cherryUrl from '../assets/pictures/cherry.svg';
import fishUrl from '../assets/pictures/fish.svg';
import foxUrl from '../assets/pictures/fox.svg';
import frogUrl from '../assets/pictures/frog.svg';
import owlUrl from '../assets/pictures/owl.svg';
import rocketUrl from '../assets/pictures/rocket.svg';
import starUrl from '../assets/pictures/star.svg';
import sunUrl from '../assets/pictures/sun.svg';
import treeUrl from '../assets/pictures/tree.svg';

export const PICTURE_URLS: Readonly<Record<PictureId, string>> = {
  fox: foxUrl,
  cat: catUrl,
  owl: owlUrl,
  frog: frogUrl,
  fish: fishUrl,
  bee: beeUrl,
  apple: appleUrl,
  cherry: cherryUrl,
  carrot: carrotUrl,
  rocket: rocketUrl,
  car: carUrl,
  boat: boatUrl,
  bike: bikeUrl,
  sun: sunUrl,
  star: starUrl,
  tree: treeUrl,
};
