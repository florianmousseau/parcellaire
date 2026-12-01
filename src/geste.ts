/*
 * LE GESTE SUR UN PLAN : L'ARITHMETIQUE, SANS LE NAVIGATEUR.
 *
 * `vue.ts` dit pourquoi une vue passe par le serveur : le fond est demande pour
 * UN cadre, et rien n'est charge dehors. Ce module ne revient pas dessus. Il
 * comble ce qui manquait entre deux vues : pendant que le doigt glisse ou
 * pince, le dessin SERVI le suit, deforme ; quand le doigt se leve, on calcule
 * la vue que ce geste demande, et le serveur la redessine nette.
 *
 * Le geste se compte en FRACTIONS du cadre affiche, jamais en pixels : la meme
 * arithmetique sert un telephone et un grand ecran, et se teste sans ecran.
 * Un point du dessin `q` s'affiche en `p = t + k * q`, ou `t = (tx, ty)` est le
 * deplacement et `k` l'agrandissement.
 */

import { NIVEAUX, type Vue } from './vue.ts';
import type { Cadre } from './plan.ts';

export interface Geste {
	/** Le deplacement du dessin vers la droite, en fraction de sa largeur. */
	readonly tx: number;
	/** Le deplacement du dessin vers le bas, en fraction de sa hauteur. */
	readonly ty: number;
	/** L'agrandissement : 1 laisse le dessin a sa taille. */
	readonly k: number;
}

export const IMMOBILE: Geste = { tx: 0, ty: 0, k: 1 };

/*
 * L'ECHELLE EST CELLE DE LA PAGE. Les demi-largeurs offertes, en metres, du
 * plus large au plus serre : celles de `vue.ts` par defaut, mais un plan de
 * commune ou de zonage a les siennes, plus larges, et le rang `z` de son
 * adresse se lit dans SON echelle. Lue dans la mauvaise, un pincement pour
 * serrer elargissait de huit kilometres.
 */
export type Echelle = readonly number[];

/** Le geste prolonge d'un glissement, en fractions du cadre. */
export const glisse = (geste: Geste, dx: number, dy: number): Geste => ({
	...geste,
	tx: geste.tx + dx,
	ty: geste.ty + dy
});

/*
 * LES BORNES DE L'AGRANDISSEMENT. Elles se disent en largeur au sol, parce que
 * c'est elle qui a un sens : plus serre que le dernier niveau, on etire un
 * dessin sans rien apprendre ; plus large que le premier, on flotte dans du
 * vide. La marge laisse le geste depasser un peu avant de buter, sinon le doigt
 * sent un mur des le premier millimetre.
 */
const MARGE = 1.5;

const bornesDeK = (largeurMetres: number, echelle: Echelle): readonly [number, number] => {
	const plusLarge = 2 * (echelle[0] ?? 1600) * MARGE;
	const plusSerre = (2 * (echelle.at(-1) ?? 25)) / MARGE;
	return [largeurMetres / plusLarge, largeurMetres / plusSerre];
};

/**
 * Le geste agrandi d'un facteur autour d'un point de l'ecran qui ne bouge pas.
 *
 * `x` et `y` sont des fractions du cadre : c'est le point sous la molette, ou
 * le milieu des deux doigts. `largeurMetres` est la largeur au sol du dessin
 * servi ; elle borne l'agrandissement.
 */
export function agrandi(
	geste: Geste,
	facteur: number,
	x: number,
	y: number,
	largeurMetres: number,
	echelle: Echelle = NIVEAUX
): Geste {
	const [min, max] = bornesDeK(largeurMetres, echelle);
	/* Un dessin servi deja hors de l'echelle ne doit pas rendre un intervalle
	   vide : on garde au moins sa taille actuelle dans les bornes. */
	const k = Math.min(Math.max(max, 1), Math.max(Math.min(min, 1), geste.k * facteur));
	const vrai = k / geste.k;
	return {
		tx: x - (x - geste.tx) * vrai,
		ty: y - (y - geste.ty) * vrai,
		k
	};
}

/**
 * Le rang du niveau dont la demi-largeur est la plus proche de celle demandee.
 *
 * Le plus proche EN RAPPORT : d'un cran a l'autre les largeurs doublent, donc
 * ce qui separe deux crans est leur moyenne geometrique.
 */
export function niveauLePlusProche(demiLargeurMetres: number, echelle: Echelle = NIVEAUX): number {
	let meilleur = 0;
	let ecart = Infinity;
	echelle.forEach((demi, rang) => {
		const e = Math.abs(Math.log(demiLargeurMetres / demi));
		if (e < ecart) {
			ecart = e;
			meilleur = rang;
		}
	});
	return meilleur;
}

/*
 * EN DECA, LE DOIGT A TREMBLE. Deux centiemes du cadre en deplacement, cinq
 * centiemes en agrandissement : recharger une vue pour si peu la ferait
 * clignoter sans rien montrer de neuf.
 */
const TREMBLEMENT = 0.02;
const FREMISSEMENT = 0.05;

/** Faux quand le geste n'a rien demande : le dessin revient en place. */
export const aBouge = (geste: Geste): boolean =>
	Math.abs(geste.k - 1) > FREMISSEMENT ||
	Math.hypot(geste.tx + (geste.k - 1) / 2, geste.ty + (geste.k - 1) / 2) > TREMBLEMENT * geste.k;

/*
 * A PARTIR DE LA, LE LECTEUR A DEMANDE UN CRAN. Les crans doublent : un seul
 * pas de molette, 1,2, retombe toujours sur le cran d'ou il part, et la vue
 * rechargee revenait a l'identique. Mesure dans un navigateur le 2026-12-01 :
 * la molette ne faisait rien. Un agrandissement net mene donc au moins au
 * premier cran qui change vraiment la largeur SERVIE.
 *
 * LA LARGEUR SERVIE, PAS SON CRAN LE PLUS PROCHE. Un dessin cadre sur ses
 * parcelles n'est sur aucun cran : a 70 m de demi-largeur, le cran voisin du
 * plus proche (50) etait 25, et un pas de molette sautait de 70 a 25.
 */
const INTENTION = 1.15;
/** En deca de cet ecart, un cran ne change pas ce qu'on voit du dessin servi. */
const MEME_LARGEUR = 0.05;

const cranVoulu = (demiServie: number, k: number, echelle: Echelle): number => {
	const montre = niveauLePlusProche(demiServie / k, echelle);
	const demi = echelle[montre] ?? demiServie;
	if (k > INTENTION && demi >= demiServie * (1 - MEME_LARGEUR)) {
		const plusSerre = echelle.findIndex((m) => m < demiServie * (1 - MEME_LARGEUR));
		return plusSerre === -1 ? echelle.length - 1 : plusSerre;
	}
	if (k < 1 / INTENTION && demi <= demiServie * (1 + MEME_LARGEUR)) {
		const plusLarge = echelle.findLastIndex((m) => m > demiServie * (1 + MEME_LARGEUR));
		return plusLarge === -1 ? 0 : plusLarge;
	}
	return montre;
};

/**
 * LA VUE QUE LE GESTE DEMANDE, sur un dessin servi pour `cadre`.
 *
 * Le centre est le point du dessin qui se trouve AU MILIEU de l'ecran quand le
 * doigt se leve. Le niveau est le cran le plus proche de la largeur montree ;
 * un simple glissement garde donc le cran le plus proche du dessin servi, y
 * compris quand celui-ci avait ete cadre sur ses parcelles et non sur un cran.
 */
export function vueDuGeste(
	cadre: Cadre,
	largeurMetres: number,
	geste: Geste,
	echelle: Echelle = NIVEAUX
): Vue {
	const qx = (0.5 - geste.tx) / geste.k;
	const qy = (0.5 - geste.ty) / geste.k;
	return {
		lon: cadre.ouest + qx * (cadre.est - cadre.ouest),
		lat: cadre.nord - qy * (cadre.nord - cadre.sud),
		niveau: cranVoulu(largeurMetres / 2, geste.k, echelle)
	};
}
