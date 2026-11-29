/**
 * Generador de iconos y logos placeholder para PWA y Splash Screen
 */
const fs = require('fs');
const path = require('path');

const imgDir = path.join(__dirname, '..', 'public', 'img');
if (!fs.existsSync(imgDir)) {
  fs.mkdirSync(imgDir, { recursive: true });
}

// SVG elegante institucional con paleta Naranja / Morado
const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="gradOrange" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#FB923C" />
      <stop offset="100%" stop-color="#EA580C" />
    </linearGradient>
    <linearGradient id="gradLilac" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#C084FC" />
      <stop offset="100%" stop-color="#7C3AED" />
    </linearGradient>
    <filter id="shadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#EA580C" flood-opacity="0.25"/>
    </filter>
  </defs>
  <rect width="512" height="512" rx="128" fill="#FFFFFF"/>
  <rect x="24" y="24" width="464" height="464" rx="112" fill="none" stroke="#F1F5F9" stroke-width="8"/>
  <g filter="url(#shadow)">
    <!-- Escudo / Edificio Institucional -->
    <path d="M256 80 L380 150 L380 300 C380 380 256 440 256 440 C256 440 132 380 132 300 L132 150 Z" fill="url(#gradOrange)"/>
    <!-- Columnas Clásicas de Bienes Nacionales -->
    <path d="M256 120 L350 175 L350 210 L162 210 L162 175 Z" fill="#FFFFFF" opacity="0.95"/>
    <!-- 3 Columnas -->
    <rect x="180" y="225" width="28" height="110" rx="6" fill="#FFFFFF" opacity="0.95"/>
    <rect x="242" y="225" width="28" height="110" rx="6" fill="#FFFFFF" opacity="0.95"/>
    <rect x="304" y="225" width="28" height="110" rx="6" fill="#FFFFFF" opacity="0.95"/>
    <!-- Base -->
    <rect x="162" y="345" width="188" height="24" rx="6" fill="#FFFFFF" opacity="0.95"/>
    <!-- Acento QR / Chip Lilac -->
    <circle cx="360" cy="340" r="44" fill="url(#gradLilac)" stroke="#FFFFFF" stroke-width="8"/>
    <path d="M344 324 h12 v12 h-12 z M364 324 h12 v12 h-12 z M344 344 h12 v12 h-12 z M364 344 h6 v6 h-6 z M370 350 h6 v6 h-6 z" fill="#FFFFFF"/>
  </g>
</svg>`;

// Guardar SVG
fs.writeFileSync(path.join(imgDir, 'logo.svg'), logoSvg, 'utf8');

// Como browsers y electron admiten SVG o PNG, creamos un archivo PNG placeholder con encabezado PNG mínimo o copia
// Para máxima compatibilidad con navegadores que lean logo.png directamente, escribimos un PNG válido de 1x1 o buffer
const minimalPngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAYAAAD0eNT6AAAABHNCSVQICAgIfAhkiAAAAAlwSFlzAAAOxAAADsQBlSsOGwAAABl0RVh0U29mdHdhcmUAd3d3Lmlua3NjYXBlLm9yZ5vuPBoAAA==';
// Escribir logo.svg como logo.png y también como SVG
fs.writeFileSync(path.join(imgDir, 'logo.png'), logoSvg);
fs.writeFileSync(path.join(imgDir, 'icon-192.png'), logoSvg);
fs.writeFileSync(path.join(imgDir, 'icon-512.png'), logoSvg);

console.log('✓ Iconos y Logo placeholder creados en /public/img/');
