import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suivreLeGeste, type Couche } from './geste-navigateur.ts';
import type { Geste } from './geste.ts';

/* Une carte de 400 x 200 pixels, posee en (100, 50), sans navigateur. */
class FausseCarte extends EventTarget {
	captures: number[] = [];
	/* L'evenement part de la carte : c'est elle qui dit si le doigt est sur une commande. */
	surCommande = false;
	closest(): object | null {
		return this.surCommande ? {} : null;
	}
	getBoundingClientRect(): object {
		return { left: 100, top: 50, width: 400, height: 200 };
	}
	setPointerCapture(id: number): void {
		this.captures.push(id);
	}
}

interface Banc {
	readonly carte: FausseCarte;
	readonly couche: Couche;
	readonly finis: Geste[];
	readonly envoyer: (type: string, champs: object) => Event;
	readonly prise: ReturnType<typeof suivreLeGeste>;
}

const monter = (saufSur?: string): Banc => {
	const carte = new FausseCarte();
	const couche: Couche = { style: { transform: '', transformOrigin: '' } };
	const finis: Geste[] = [];
	const prise = suivreLeGeste(carte as unknown as HTMLElement, {
		couches: [couche],
		largeurMetres: 400,
		...(saufSur === undefined ? {} : { saufSur }),
		surFin: (g) => finis.push(g)
	});
	const envoyer = (type: string, champs: object): Event => {
		const e = Object.assign(new Event(type, { cancelable: true }), champs);
		carte.dispatchEvent(e);
		return e;
	};
	return { carte, couche, finis, envoyer, prise };
};

const doigt = (id: number, x: number, y: number): object => ({
	pointerId: id,
	pointerType: 'touch',
	button: 0,
	clientX: x,
	clientY: y
});

test('un glissement deforme la couche puis rend le geste en fractions du cadre', () => {
	const b = monter();
	b.envoyer('pointerdown', doigt(1, 200, 100));
	b.envoyer('pointermove', doigt(1, 300, 150));
	assert.match(b.couche.style.transform, /^translate\(100\.00px, 50\.00px\) scale\(1\.0000\)$/);
	assert.equal(b.finis.length, 0);
	b.envoyer('pointerup', doigt(1, 300, 150));
	assert.deepEqual(b.finis, [{ tx: 0.25, ty: 0.25, k: 1 }]);
	/* Le dessin reste deforme jusqu'a ce que l'appelant le remette. */
	assert.notEqual(b.couche.style.transform, '');
	b.prise.remettre();
	assert.equal(b.couche.style.transform, '');
});

test('sous le seuil, le geste est un clic : rien ne bouge, rien ne finit, le clic passe', () => {
	const b = monter();
	b.envoyer('pointerdown', doigt(1, 200, 100));
	b.envoyer('pointermove', doigt(1, 202, 101));
	b.envoyer('pointerup', doigt(1, 202, 101));
	assert.equal(b.couche.style.transform, '');
	assert.equal(b.finis.length, 0);
	assert.equal(b.envoyer('click', {}).defaultPrevented, false);
});

test("le clic qui suit un deplacement est annule, le suivant ne l'est plus", async () => {
	const b = monter();
	b.envoyer('pointerdown', doigt(1, 200, 100));
	b.envoyer('pointermove', doigt(1, 260, 100));
	b.envoyer('pointerup', doigt(1, 260, 100));
	assert.equal(b.envoyer('click', {}).defaultPrevented, true);
	await new Promise((fait) => setTimeout(fait, 5));
	assert.equal(b.envoyer('click', {}).defaultPrevented, false);
});

test('ecarter deux doigts agrandit autour de leur milieu', () => {
	const b = monter();
	/* Deux doigts a 100 px l'un de l'autre, autour du centre de la carte. */
	b.envoyer('pointerdown', doigt(1, 250, 150));
	b.envoyer('pointerdown', doigt(2, 350, 150));
	b.envoyer('pointermove', doigt(1, 200, 150));
	b.envoyer('pointermove', doigt(2, 400, 150));
	b.envoyer('pointerup', doigt(1, 200, 150));
	assert.equal(b.finis.length, 0, 'il reste un doigt pose');
	b.envoyer('pointerup', doigt(2, 400, 150));
	assert.equal(b.finis.length, 1);
	const g = b.finis[0];
	assert.ok(g !== undefined);
	assert.ok(Math.abs(g.k - 2) < 1e-9);
	/* Le centre de la carte est reste au centre. */
	assert.ok(Math.abs(g.tx + g.k * 0.5 - 0.5) < 1e-9);
	assert.ok(Math.abs(g.ty + g.k * 0.5 - 0.5) < 1e-9);
});

test('un geste parti d une commande du plan lui appartient', () => {
	const b = monter('.calque a');
	b.carte.surCommande = true;
	b.envoyer('pointerdown', doigt(1, 200, 100));
	b.envoyer('pointermove', doigt(1, 300, 100));
	b.envoyer('pointerup', doigt(1, 300, 100));
	assert.equal(b.couche.style.transform, '');
	assert.equal(b.finis.length, 0);
});

test('la molette agrandit sous le curseur, retient la page, et finit au repos', async () => {
	const b = monter();
	const e = b.envoyer('wheel', { clientX: 300, clientY: 150, deltaY: -3 });
	assert.equal(e.defaultPrevented, true);
	assert.match(b.couche.style.transform, /scale\(1\.2000\)/);
	assert.equal(b.finis.length, 0);
	await new Promise((fait) => setTimeout(fait, 400));
	assert.equal(b.finis.length, 1);
	assert.ok(Math.abs((b.finis[0]?.k ?? 0) - 1.2) < 1e-9);
});

test('la souris ne traine pas un lien, et un bouton droit ne deplace rien', () => {
	const b = monter();
	assert.equal(b.envoyer('dragstart', {}).defaultPrevented, true);
	b.envoyer('pointerdown', { ...doigt(1, 200, 100), pointerType: 'mouse', button: 2 });
	b.envoyer('pointermove', doigt(1, 300, 100));
	assert.equal(b.couche.style.transform, '');
});

test('une fois lachee, la carte n ecoute plus', () => {
	const b = monter();
	b.prise.lacher();
	b.envoyer('pointerdown', doigt(1, 200, 100));
	b.envoyer('pointermove', doigt(1, 300, 100));
	assert.equal(b.couche.style.transform, '');
});
