(function () {
    'use strict';

    if (window.__chiroChristmasThemeInit) return;
    window.__chiroChristmasThemeInit = true;

    const BULB_CLASSES = ['bulb-red', 'bulb-gold', 'bulb-green', 'bulb-blue', 'bulb-warm'];

    function prefersReducedMotion() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    /* ------------------------------------------------------------------
       1. Navbar Christmas String Lights
       ------------------------------------------------------------------ */
    function mountNavbarLights() {
        const navbar = document.querySelector('nav.navbar');
        if (!navbar || navbar.querySelector('.christmas-lights-bar')) return;

        const bar = document.createElement('div');
        bar.className = 'christmas-lights-bar';
        bar.setAttribute('aria-hidden', 'true');
        navbar.appendChild(bar);

        function populateBulbs() {
            const width = window.innerWidth || 1024;
            const spacing = width < 640 ? 44 : 58;
            const count = Math.max(8, Math.min(34, Math.floor(width / spacing)));
            if (bar.childElementCount === count) return;

            bar.innerHTML = '';
            for (let i = 0; i < count; i++) {
                const bulb = document.createElement('span');
                bulb.className = 'christmas-bulb ' + BULB_CLASSES[i % BULB_CLASSES.length];
                bar.appendChild(bulb);
            }
        }

        populateBulbs();
        let resizeTimer = null;
        window.addEventListener('resize', function () {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(populateBulbs, 180);
        });
    }

    /* ------------------------------------------------------------------
       2. Falling Snowflakes Canvas
       ------------------------------------------------------------------ */
    function mountSnowfall() {
        if (prefersReducedMotion()) return;

        const canvas = document.createElement('canvas');
        canvas.id = 'theme-christmas-snow';
        canvas.setAttribute('aria-hidden', 'true');
        document.body.appendChild(canvas);

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let width = 0;
        let height = 0;
        let dpr = 1;
        let flakes = [];
        let rafId = null;
        let lastTime = 0;

        function createFlake(randomY) {
            const isCrystal = Math.random() < 0.24;
            const radius = isCrystal
                ? 3.2 + Math.random() * 3.8
                : 1.4 + Math.random() * 3.0;
            return {
                x: Math.random() * width,
                y: randomY ? Math.random() * height : -radius * 3,
                radius: radius,
                speedY: (isCrystal ? 22 : 16) + Math.random() * 30,
                driftAmp: 12 + Math.random() * 24,
                driftFreq: 0.4 + Math.random() * 0.9,
                phase: Math.random() * Math.PI * 2,
                opacity: isCrystal ? (0.55 + Math.random() * 0.35) : (0.45 + Math.random() * 0.45),
                isCrystal: isCrystal,
                rotation: Math.random() * Math.PI * 2,
                rotSpeed: (Math.random() - 0.5) * 0.9
            };
        }

        function resizeCanvas() {
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            width = window.innerWidth;
            height = window.innerHeight;
            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            const targetCount = width < 640 ? 40 : (width < 1200 ? 65 : 88);
            if (flakes.length < targetCount) {
                while (flakes.length < targetCount) {
                    flakes.push(createFlake(true));
                }
            } else if (flakes.length > targetCount) {
                flakes.length = targetCount;
            }
        }

        function drawCrystal(x, y, r, rot, alpha) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rot);
            ctx.strokeStyle = 'rgba(255, 255, 255, ' + alpha.toFixed(2) + ')';
            ctx.lineWidth = Math.max(1, r * 0.22);
            ctx.lineCap = 'round';
            ctx.shadowColor = 'rgba(130, 180, 225, 0.45)';
            ctx.shadowBlur = 3;

            for (let i = 0; i < 6; i++) {
                ctx.beginPath();
                ctx.moveTo(0, 0);
                ctx.lineTo(0, -r);
                ctx.moveTo(0, -r * 0.55);
                ctx.lineTo(r * 0.28, -r * 0.8);
                ctx.moveTo(0, -r * 0.55);
                ctx.lineTo(-r * 0.28, -r * 0.8);
                ctx.stroke();
                ctx.rotate(Math.PI / 3);
            }
            ctx.restore();
        }

        function renderFrame(timestamp) {
            if (document.hidden) {
                rafId = null;
                return;
            }

            if (!lastTime) lastTime = timestamp;
            const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
            lastTime = timestamp;

            ctx.clearRect(0, 0, width, height);

            for (let i = 0; i < flakes.length; i++) {
                const f = flakes[i];
                f.y += f.speedY * dt;
                f.phase += f.driftFreq * dt;
                f.x += Math.sin(f.phase) * f.driftAmp * dt;
                f.rotation += f.rotSpeed * dt;

                if (f.y > height + f.radius * 4) {
                    flakes[i] = createFlake(false);
                    continue;
                }
                if (f.x < -12) f.x = width + 12;
                if (f.x > width + 12) f.x = -12;

                if (f.isCrystal) {
                    drawCrystal(f.x, f.y, f.radius, f.rotation, f.opacity);
                } else {
                    ctx.beginPath();
                    ctx.arc(f.x, f.y, f.radius, 0, Math.PI * 2);
                    ctx.fillStyle = 'rgba(255, 255, 255, ' + f.opacity.toFixed(2) + ')';
                    ctx.shadowColor = 'rgba(135, 185, 230, 0.45)';
                    ctx.shadowBlur = 4;
                    ctx.fill();
                    ctx.shadowBlur = 0;
                }
            }

            rafId = window.requestAnimationFrame(renderFrame);
        }

        function startAnimation() {
            if (rafId !== null || document.hidden) return;
            lastTime = 0;
            rafId = window.requestAnimationFrame(renderFrame);
        }

        resizeCanvas();
        startAnimation();

        let resizeTimer = null;
        window.addEventListener('resize', function () {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(resizeCanvas, 150);
        });

        document.addEventListener('visibilitychange', function () {
            if (document.hidden) {
                if (rafId !== null) {
                    window.cancelAnimationFrame(rafId);
                    rafId = null;
                }
            } else {
                startAnimation();
            }
        });
    }

    /* ------------------------------------------------------------------
       3. Santa Hats on Profile Pictures in Feed & Tetterhoekje
       ------------------------------------------------------------------ */
    function mountFeedAvatarHats() {
        const path = window.location.pathname || '';
        const isFeedPage =
            path === '/feed' ||
            path.startsWith('/feed/') ||
            path === '/tetterhoekje' ||
            path.startsWith('/tetterhoekje/') ||
            Boolean(document.querySelector('.post-card, .feed-header-card'));

        if (!isFeedPage) return;

        const TRANSFER_CLASSES = ['me-1', 'me-2', 'me-3', 'me-4', 'mb-1', 'mb-2', 'flex-shrink-0'];
        const AVATAR_SELECTOR = [
            '.avatar-circle',
            'img.rounded-circle[src*="/uploads/profiles/"]',
            '.post-card img.rounded-circle',
            '#likesModalList .rounded-circle'
        ].join(', ');

        function decorateAvatar(el) {
            if (!el || !el.parentNode) return;
            if (el.closest('.xmas-avatar-wrap, nav.navbar, #polaroid-overlay')) return;
            // Skip large non-avatar images if any
            if (el.tagName === 'IMG') {
                const w = el.offsetWidth || parseInt(el.style.width, 10) || 0;
                if (w > 96) return;
            }

            const wrap = document.createElement('span');
            wrap.className = 'xmas-avatar-wrap';

            for (let i = 0; i < TRANSFER_CLASSES.length; i++) {
                const cls = TRANSFER_CLASSES[i];
                if (el.classList.contains(cls)) {
                    wrap.classList.add(cls);
                    el.classList.remove(cls);
                }
            }

            el.parentNode.insertBefore(wrap, el);
            wrap.appendChild(el);

            const hat = document.createElement('span');
            hat.className = Math.random() < 0.5 ? 'xmas-santa-hat' : 'xmas-elf-hat';
            hat.setAttribute('aria-hidden', 'true');
            wrap.appendChild(hat);
        }

        function scan(root) {
            if (!root || root.nodeType !== 1) return;
            if (root.matches && root.matches(AVATAR_SELECTOR)) {
                decorateAvatar(root);
            }
            const nodes = root.querySelectorAll ? root.querySelectorAll(AVATAR_SELECTOR) : [];
            for (let i = 0; i < nodes.length; i++) {
                decorateAvatar(nodes[i]);
            }
        }

        scan(document.body);

        // Also decorate avatars added dynamically (infinite scroll, new comments, likes modal)
        if (typeof MutationObserver !== 'undefined') {
            const observer = new MutationObserver(function (mutations) {
                for (let i = 0; i < mutations.length; i++) {
                    const added = mutations[i].addedNodes;
                    for (let j = 0; j < added.length; j++) {
                        const node = added[j];
                        if (node.nodeType === 1 && !node.classList.contains('xmas-avatar-wrap')) {
                            scan(node);
                        }
                    }
                }
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }
    }

    /* ------------------------------------------------------------------
       4. Subtle Background Santa Sleigh Flyby
       ------------------------------------------------------------------ */
    function mountBackgroundSleigh() {
        if (prefersReducedMotion()) return;

        const layer = document.createElement('div');
        layer.className = 'christmas-sleigh-layer';
        layer.setAttribute('aria-hidden', 'true');

        const sleigh = document.createElement('div');
        sleigh.className = 'christmas-sleigh';
        sleigh.innerHTML =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 90" fill="none">' +
                // Soft stardust trail behind runners
                '<circle cx="14" cy="63" r="2.2" fill="#d4af37" opacity="0.55"/>' +
                '<circle cx="28" cy="60" r="1.6" fill="#9bc2e6" opacity="0.6"/>' +
                '<circle cx="40" cy="66" r="1.4" fill="#d4af37" opacity="0.45"/>' +
                // Sleigh runners & body
                '<path d="M52 66 C60 72 112 72 126 62 C131 58 132 53 128 51" stroke="#4a739c" stroke-width="2.6" stroke-linecap="round"/>' +
                '<path d="M68 62 L66 68 M108 61 L106 67" stroke="#4a739c" stroke-width="2.2" stroke-linecap="round"/>' +
                '<path d="M58 58 C56 44 64 38 72 42 C78 45 84 52 96 52 C108 52 114 44 120 43 C124 42 125 48 121 54 C116 61 106 63 92 63 L66 63 C61 63 59 61 58 58 Z" fill="#4a739c"/>' +
                // Gift sack & Santa silhouette
                '<ellipse cx="76" cy="43" rx="9" ry="7" fill="#5e87b0"/>' +
                '<circle cx="96" cy="43" r="6" fill="#4a739c"/>' +
                '<circle cx="97" cy="34" r="4.5" fill="#4a739c"/>' +
                '<path d="M92 32 C94 25 101 24 106 28 C102 29 100 31 100 33 Z" fill="#b84a4a"/>' +
                '<circle cx="107" cy="29" r="1.8" fill="#ffffff"/>' +
                // Reins connecting sleigh to reindeer
                '<path d="M118 48 Q144 53 166 44 Q194 50 222 42 Q250 48 276 40" stroke="#4a739c" stroke-width="1.3" stroke-linecap="round" opacity="0.7"/>' +
                // Reindeer 1 (back)
                '<g transform="translate(152, 27)" fill="#4a739c">' +
                    '<ellipse cx="18" cy="22" rx="11" ry="5.2"/>' +
                    '<path d="M26 19 L31 11 L35 12 L30 21 Z"/>' +
                    '<ellipse cx="34" cy="11" rx="4.2" ry="2.7"/>' +
                    '<path d="M32 9 L30 3 M32 6 L28 5 M34 8 L35 2 M35 5 L38 4" stroke="#4a739c" stroke-width="1.4" stroke-linecap="round"/>' +
                    '<path d="M10 25 L4 33 M14 26 L12 34 M23 25 L29 33 M26 24 L33 30" stroke="#4a739c" stroke-width="2" stroke-linecap="round"/>' +
                '</g>' +
                // Reindeer 2 (middle)
                '<g transform="translate(206, 23)" fill="#4a739c">' +
                    '<ellipse cx="18" cy="22" rx="11" ry="5.2"/>' +
                    '<path d="M26 19 L31 11 L35 12 L30 21 Z"/>' +
                    '<ellipse cx="34" cy="11" rx="4.2" ry="2.7"/>' +
                    '<path d="M32 9 L30 3 M32 6 L28 5 M34 8 L35 2 M35 5 L38 4" stroke="#4a739c" stroke-width="1.4" stroke-linecap="round"/>' +
                    '<path d="M10 25 L4 33 M14 26 L12 34 M23 25 L29 33 M26 24 L33 30" stroke="#4a739c" stroke-width="2" stroke-linecap="round"/>' +
                '</g>' +
                // Reindeer 3 (Rudolph in front)
                '<g transform="translate(260, 19)" fill="#4a739c">' +
                    '<ellipse cx="18" cy="22" rx="11" ry="5.2"/>' +
                    '<path d="M26 19 L31 11 L35 12 L30 21 Z"/>' +
                    '<ellipse cx="34" cy="11" rx="4.2" ry="2.7"/>' +
                    '<path d="M32 9 L30 3 M32 6 L28 5 M34 8 L35 2 M35 5 L38 4" stroke="#4a739c" stroke-width="1.4" stroke-linecap="round"/>' +
                    '<path d="M10 25 L4 33 M14 26 L12 34 M23 25 L29 33 M26 24 L33 30" stroke="#4a739c" stroke-width="2" stroke-linecap="round"/>' +
                    '<circle cx="39" cy="11.5" r="2.2" fill="#e53935"/>' +
                '</g>' +
            '</svg>';

        layer.appendChild(sleigh);
        // Prepend so positioned content cards naturally sit above the background sleigh
        document.body.insertBefore(layer, document.body.firstChild);

        let timerId = null;
        let rafId = null;

        function scheduleNext(delayMs) {
            clearTimeout(timerId);
            timerId = setTimeout(runFlyby, delayMs);
        }

        function runFlyby() {
            if (document.hidden) {
                scheduleNext(10000);
                return;
            }

            const vw = window.innerWidth || 1200;
            const sleighWidth = sleigh.offsetWidth || 240;
            const leftToRight = Math.random() < 0.72;
            const startX = leftToRight ? -sleighWidth - 30 : vw + 30;
            const endX = leftToRight ? vw + 30 : -sleighWidth - 30;
            const baseTopVh = 11 + Math.random() * 16; // 11vh - 27vh
            const waveAmp = 10 + Math.random() * 10;
            const durationMs = 22000 + Math.random() * 7000;
            const maxOpacity = 0.22;
            const startTime = performance.now();

            sleigh.style.top = baseTopVh.toFixed(1) + 'vh';

            function step(now) {
                if (document.hidden) {
                    sleigh.style.opacity = '0';
                    rafId = null;
                    scheduleNext(15000);
                    return;
                }

                const progress = Math.min((now - startTime) / durationMs, 1);
                const x = startX + (endX - startX) * progress;
                const y = Math.sin(progress * Math.PI * 3) * waveAmp;
                const tilt = Math.cos(progress * Math.PI * 3) * 2.5 * (leftToRight ? 1 : -1);
                const flip = leftToRight ? 1 : -1;

                // Soft fade in at start and fade out at end
                let alpha = maxOpacity;
                if (progress < 0.1) {
                    alpha = maxOpacity * (progress / 0.1);
                } else if (progress > 0.9) {
                    alpha = maxOpacity * ((1 - progress) / 0.1);
                }

                sleigh.style.opacity = alpha.toFixed(3);
                sleigh.style.transform =
                    'translate3d(' + x.toFixed(1) + 'px, ' + y.toFixed(1) + 'px, 0) ' +
                    'scaleX(' + flip + ') rotate(' + tilt.toFixed(2) + 'deg)';

                if (progress < 1) {
                    rafId = window.requestAnimationFrame(step);
                } else {
                    sleigh.style.opacity = '0';
                    rafId = null;
                    // Relaxed 35-55s pause before the next flyby
                    scheduleNext(35000 + Math.random() * 20000);
                }
            }

            rafId = window.requestAnimationFrame(step);
        }

        // First gentle flyby after 6-10 seconds
        scheduleNext(6000 + Math.random() * 4000);

        document.addEventListener('visibilitychange', function () {
            if (!document.hidden && rafId === null) {
                scheduleNext(12000 + Math.random() * 10000);
            }
        });
    }

    /* ------------------------------------------------------------------
       5. Festive Public Page Accents (Hero Tree & Hanging Baubles)
       ------------------------------------------------------------------ */
    function mountPublicPageDecorations() {
        const heroSpread = document.querySelector('.hero-welcome-spread');
        const pageHeaders = document.querySelectorAll('.hero-welcome-spread, .scrapbook-page-header');

        pageHeaders.forEach(function (header) {
            if (header.querySelector('.xmas-bauble-cluster')) return;

            const leftBaubles = document.createElement('div');
            leftBaubles.className = 'xmas-bauble-cluster left';
            leftBaubles.setAttribute('aria-hidden', 'true');
            leftBaubles.innerHTML =
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 100" fill="none">' +
                    '<line x1="20" y1="0" x2="20" y2="38" stroke="#d4af37" stroke-width="1.6"/>' +
                    '<rect x="16" y="36" width="8" height="4" rx="1.5" fill="#d4af37"/>' +
                    '<circle cx="20" cy="52" r="12" fill="#c62828" stroke="#991b1b" stroke-width="1.5"/>' +
                    '<path d="M11 52 Q20 46 29 52" stroke="#ffd54f" stroke-width="1.6" fill="none" opacity="0.85"/>' +
                    '<circle cx="16" cy="47" r="2.2" fill="#ffffff" opacity="0.45"/>' +
                    '<line x1="46" y1="0" x2="46" y2="58" stroke="#d4af37" stroke-width="1.4"/>' +
                    '<rect x="43" y="56" width="6" height="3.5" rx="1" fill="#d4af37"/>' +
                    '<circle cx="46" cy="69" r="9.5" fill="#d4af37" stroke="#b58918" stroke-width="1.4"/>' +
                    '<circle cx="43" cy="65.5" r="2" fill="#ffffff" opacity="0.55"/>' +
                '</svg>';
            header.appendChild(leftBaubles);

            const rightBaubles = document.createElement('div');
            rightBaubles.className = 'xmas-bauble-cluster right';
            rightBaubles.setAttribute('aria-hidden', 'true');
            rightBaubles.innerHTML =
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 100" fill="none">' +
                    '<line x1="18" y1="0" x2="18" y2="56" stroke="#d4af37" stroke-width="1.4"/>' +
                    '<rect x="15" y="54" width="6" height="3.5" rx="1" fill="#d4af37"/>' +
                    '<circle cx="18" cy="67" r="9.5" fill="#2e7d32" stroke="#1b5e20" stroke-width="1.4"/>' +
                    '<circle cx="15" cy="63.5" r="2" fill="#ffffff" opacity="0.45"/>' +
                    '<line x1="44" y1="0" x2="44" y2="36" stroke="#d4af37" stroke-width="1.6"/>' +
                    '<rect x="40" y="34" width="8" height="4" rx="1.5" fill="#d4af37"/>' +
                    '<circle cx="44" cy="50" r="12" fill="#c62828" stroke="#991b1b" stroke-width="1.5"/>' +
                    '<path d="M35 50 Q44 56 53 50" stroke="#ffd54f" stroke-width="1.6" fill="none" opacity="0.85"/>' +
                    '<circle cx="40" cy="45" r="2.2" fill="#ffffff" opacity="0.45"/>' +
                '</svg>';
            header.appendChild(rightBaubles);
        });

        if (heroSpread && !heroSpread.querySelector('.xmas-hero-corner-deco')) {
            const treeDeco = document.createElement('div');
            treeDeco.className = 'xmas-hero-corner-deco';
            treeDeco.setAttribute('aria-hidden', 'true');
            treeDeco.innerHTML =
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 92 100" fill="none">' +
                    // Mini decorated Christmas tree
                    '<rect x="42" y="76" width="12" height="14" rx="2" fill="#724c2a"/>' +
                    '<path d="M48 16 L24 46 L35 46 L18 66 L31 66 L14 82 L82 82 L65 66 L78 66 L61 46 L72 46 Z" fill="#2e7d32" stroke="#1b5e20" stroke-width="2" stroke-linejoin="round"/>' +
                    // Star on top
                    '<path d="M48 6 L50.8 12.2 L57.5 13 L52.5 17.4 L53.9 24 L48 20.6 L42.1 24 L43.5 17.4 L38.5 13 L45.2 12.2 Z" fill="#ffd54f" stroke="#d4a017" stroke-width="1.2"/>' +
                    // Ornaments on tree
                    '<circle cx="44" cy="36" r="3" fill="#e53935"/>' +
                    '<circle cx="56" cy="42" r="2.6" fill="#ffd54f"/>' +
                    '<circle cx="36" cy="56" r="3" fill="#ffd54f"/>' +
                    '<circle cx="54" cy="59" r="3.2" fill="#e53935"/>' +
                    '<circle cx="30" cy="74" r="3" fill="#64b5f6"/>' +
                    '<circle cx="48" cy="73" r="3" fill="#ffd54f"/>' +
                    '<circle cx="64" cy="75" r="3" fill="#e53935"/>' +
                    // Tiny wrapped gift next to trunk
                    '<rect x="64" y="79" width="18" height="14" rx="2.5" fill="#c62828" stroke="#991b1b" stroke-width="1.5"/>' +
                    '<rect x="71" y="79" width="4" height="14" fill="#ffd54f"/>' +
                    '<rect x="64" y="84" width="18" height="3.5" fill="#ffd54f"/>' +
                    '<path d="M73 79 C69 73 65 76 70 79 M73 79 C77 73 81 76 76 79" stroke="#ffd54f" stroke-width="1.8" stroke-linecap="round"/>' +
                '</svg>';
            heroSpread.appendChild(treeDeco);
        }
    }

    function init() {
        if (!document.body.classList.contains('theme-christmas')) return;
        mountNavbarLights();
        mountSnowfall();
        mountFeedAvatarHats();
        mountBackgroundSleigh();
        mountPublicPageDecorations();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
