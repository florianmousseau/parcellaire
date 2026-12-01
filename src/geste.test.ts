import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aBouge, agrandi, glisse, IMMOBILE, niveauLePlusProche, vueDuGeste } from './geste.ts';
import { NIVEAUX } from './vue.ts';
import type { Cadre } from './plan.ts';

/* Un cadre de 400 m de large pres de Paris, deux fois plus large que haut. */
const CADRE: Cadre = { ouest: 2.39, est: 2.4, sud: 48.785, nord: 48.79 };
const LARGEUR = 400;

test('un geste immobile rend le centre du cadre et le cran de sa largeur', () => {
	const vue = vueDuGeste(CADRE, LARGEUR, IMMOBILE);
	assert.ok(Math.abs(vue.lon - 2.395) < 1e-9);
	assert.ok(Math.abs(vue.lat - 48.7875) < 1e-9);
	assert.equal(NIVEAUX[vue.niveau], 200);
});

test("glisser le dessin vers la droite montre ce qui etait a l'ouest", () => {
	const vue = vueDuGeste(CADRE, LARGEUR, glisse(IMMOBILE, 0.25, 0));
	assert.ok(Math.abs(vue.lon - 2.3925) < 1e-9);
	assert.ok(Math.abs(vue.lat - 48.7875) < 1e-9);
	assert.equal(NIVEAUX[vue.niveau], 200);
});

test('glisser le dessin vers le bas montre ce qui etait au nord', () => {
	const vue = vueDuGeste(CADRE, LARGEUR, glisse(IMMOBILE, 0, 0.5));
	assert.ok(Math.abs(vue.lat - 48.79) < 1e-9);
});

test('agrandir deux fois autour du centre garde le centre et serre un cran', () => {
	const vue = vueDuGeste(CADRE, LARGEUR, agrandi(IMMOBILE, 2, 0.5, 0.5, LARGEUR));
	assert.ok(Math.abs(vue.lon - 2.395) < 1e-9);
	assert.equal(NIVEAUX[vue.niveau], 100);
});

test('le point sous le doigt ne bouge pas quand on agrandit autour de lui', () => {
	const g = agrandi(IMMOBILE, 2, 0.25, 0.75, LARGEUR);
	/* Le point du dessin (0.25, 0.75) s'affiche toujours en (0.25, 0.75). */
	assert.ok(Math.abs(g.tx + g.k * 0.25 - 0.25) < 1e-9);
	assert.ok(Math.abs(g.ty + g.k * 0.75 - 0.75) < 1e-9);
});

test("l'agrandissement bute un peu apres le cran le plus serre et le plus large", () => {
	const serre = agrandi(IMMOBILE, 1000, 0.5, 0.5, LARGEUR);
	assert.ok(Math.abs(LARGEUR / serre.k - (2 * 25) / 1.5) < 1e-9);
	const large = agrandi(IMMOBILE, 0.0001, 0.5, 0.5, LARGEUR);
	assert.ok(Math.abs(LARGEUR / large.k - 2 * 1600 * 1.5) < 1e-9);
	assert.equal(NIVEAUX[vueDuGeste(CADRE, LARGEUR, serre).niveau], 25);
	assert.equal(NIVEAUX[vueDuGeste(CADRE, LARGEUR, large).niveau], 1600);
});

test("un dessin servi hors de l'echelle ne se fait pas rabattre par un pas de molette", () => {
	/* Une commune entiere, 12 km : elargir ne fait rien, serrer marche. */
	assert.equal(agrandi(IMMOBILE, 0.5, 0.5, 0.5, 12_000).k, 1);
	assert.equal(agrandi(IMMOBILE, 2, 0.5, 0.5, 12_000).k, 2);
});

test('le cran le plus proche se compte en rapport, pas en difference', () => {
	/* 140 m est plus pres de 100 que de 200 en difference, et aussi en rapport ;
	   145 m passe du cote de 200, la moyenne geometrique etant 141. */
	assert.equal(NIVEAUX[niveauLePlusProche(140)], 100);
	assert.equal(NIVEAUX[niveauLePlusProche(145)], 200);
	assert.equal(NIVEAUX[niveauLePlusProche(9000)], 1600);
	assert.equal(NIVEAUX[niveauLePlusProche(1)], 25);
});

test("un tremblement n'est pas un geste", () => {
	assert.equal(aBouge(IMMOBILE), false);
	assert.equal(aBouge(glisse(IMMOBILE, 0.01, 0.01)), false);
	assert.equal(aBouge(glisse(IMMOBILE, 0.05, 0)), true);
	assert.equal(aBouge(agrandi(IMMOBILE, 1.03, 0.5, 0.5, LARGEUR)), false);
	assert.equal(aBouge(agrandi(IMMOBILE, 1.2, 0.5, 0.5, LARGEUR)), true);
});

test('un seul pas de molette mene au cran voisin, dans son sens', () => {
	/* 400 m servis, cran 200. Un pas de 1,2 montre 333 m : le cran le plus
	   proche est encore 200, et sans coup de pouce la vue ne changeait pas. */
	const serre = vueDuGeste(CADRE, LARGEUR, agrandi(IMMOBILE, 1.2, 0.5, 0.5, LARGEUR));
	assert.equal(NIVEAUX[serre.niveau], 100);
	const large = vueDuGeste(CADRE, LARGEUR, agrandi(IMMOBILE, 1 / 1.2, 0.5, 0.5, LARGEUR));
	assert.equal(NIVEAUX[large.niveau], 400);
});

test('un agrandissement leger ne change pas de cran, et le bout de l echelle tient', () => {
	const leger = vueDuGeste(CADRE, LARGEUR, agrandi(IMMOBILE, 1.1, 0.5, 0.5, LARGEUR));
	assert.equal(NIVEAUX[leger.niveau], 200);
	/* 50 m servis, cran 25, le plus serre : agrandir encore y reste. */
	const auBout = vueDuGeste(CADRE, 50, agrandi(IMMOBILE, 1.2, 0.5, 0.5, 50));
	assert.equal(NIVEAUX[auBout.niveau], 25);
});

test('une page qui a sa propre echelle y lit son rang et ses bornes', () => {
	/* Un plan de commune : onze crans, de 25,6 km a 25 m de demi-largeur. */
	const COMMUNE = [25_600, 12_800, 6_400, 3_200, 1_600, 800, 400, 200, 100, 50, 25];
	/* 9 km servis, pinces 4 fois : 2,2 km montres, soit le cran de 800 m... dans
	   CETTE echelle, au rang 5 et non au rang 1 de l echelle par defaut. */
	const g = agrandi(IMMOBILE, 4, 0.5, 0.5, 9000, COMMUNE);
	assert.equal(g.k, 4);
	const vue = vueDuGeste(CADRE, 9000, g, COMMUNE);
	assert.equal(vue.niveau, 5);
	assert.equal(COMMUNE[vue.niveau], 800);
	/* Et elle laisse elargir la ou l echelle par defaut butait. */
	assert.equal(agrandi(IMMOBILE, 0.5, 0.5, 0.5, 9000, COMMUNE).k, 0.5);
	assert.equal(niveauLePlusProche(9000, COMMUNE), 2);
});

test('un dessin servi hors de l echelle ne saute pas de cran', () => {
	/* 140 m servis, 70 de demi-largeur : entre les crans 100 et 50. Un pas de
	   molette mene a 50, le premier plus serre, et non a 25. */
	assert.equal(NIVEAUX[vueDuGeste(CADRE, 140, agrandi(IMMOBILE, 1.2, 0.5, 0.5, 140)).niveau], 50);
	/* 150 m servis, 75 de demi-largeur : elargir mene a 100, non a 200. */
	assert.equal(
		NIVEAUX[vueDuGeste(CADRE, 150, agrandi(IMMOBILE, 1 / 1.2, 0.5, 0.5, 150)).niveau],
		100
	);
});
