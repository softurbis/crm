from cap import *
servidor(); A = '2026-12-02T09:10:00-05:00'; reinicia(A)
W, H = 390, 800
def foto(n, alto=H): pg.screenshot(path=os.path.join(OUT, n + '.png'), clip={'x': 0, 'y': 0, 'width': W, 'height': alto}); HECHAS.append(n); print('  ', n)
with sync_playwright() as p:
    nav = p.chromium.launch(channel='chrome')
    B = lambda t, n=0: pg.get_by_role('button', name=t).nth(n)
    cx = nav.new_context(viewport={'width': W, 'height': H}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='es-PE', service_workers='block')
    cx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(URL) or r.request.url.startswith('data:') else r.abort()); pg = cx.new_page(); pg.goto(URL + '/vendedores'); pg.wait_for_timeout(1200); foto('a-entrar')
    cx, pg = contexto(nav, 'miguel', w=W, h=H, movil=True, claro=True, ahora=A)
    ir(pg, '/prospectos'); foto('a-prospectos')
    pg.evaluate('window.scrollTo(0,620)'); tic(pg); foto('a-lista'); pg.screenshot(path='e14.png')
    pg.evaluate('window.scrollTo(0,0)'); B('NUEVO PROSPECTO').click(); tic(pg, 3); foto('a-nuevo')
    ir(pg, '/prospectos'); pg.locator('text=MARISOL CHUJANDAMA').first.click(); tic(pg, 4); foto('a-ficha')
    pg.mouse.move(195, 400); pg.locator('text=GUARDAR NOTA').first.scroll_into_view_if_needed(); tic(pg); pg.get_by_role('button', name='LLAMADA').last.click(); tic(pg, 2); pg.locator('text=GUARDAR NOTA').first.scroll_into_view_if_needed(); tic(pg); foto('a-llamada')
    ir(pg, '/vendedor'); foto('a-lotes'); pg.evaluate('window.scrollTo(0,560)'); tic(pg, 2); foto('a-lotes2')
    pg.locator('text=C-5').last.click(); tic(pg, 3); pg.screenshot(path='e15.png'); y = pg.evaluate("(()=>{const e=[...document.querySelectorAll('*')].find(x=>/ENVIAR POR WHATSAPP/i.test(x.textContent)&&x.children.length===0);return e?e.getBoundingClientRect().y+scrollY:0})()"); print('y', y); pg.evaluate('window.scrollTo(0,%d)' % max(0, y - 640)); tic(pg, 2); foto('a-cotiza')
    ir(pg, '/lista-precios'); foto('a-listaprecios')
    ir(pg, '/metas-asesores'); foto('a-meta')
    b = pg.locator('text=MI CUENTA'); 
    if b.count(): b.last.click(); tic(pg, 3); foto('a-cuenta')
    ir(pg, '/whatsapp', 2000); foto('a-chats')
    print(pg.err); mosaico(HECHAS, 'mos2.png', cols=6, ancho=320); nav.close()
