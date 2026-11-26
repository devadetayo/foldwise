import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  TextInput,
  View,
  useColorScheme,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import * as SplashScreen from 'expo-splash-screen';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { degrees, PDFDocument } from 'pdf-lib/cjs/index.js';
import { Box, Btn, Col, H1, H2, Row, Txt } from 'atomattr/react-native';
import { planBooklet, resolveStock, type BindingMethod, type Form, type LayoutId, type Plan, type PlanOptions, type Sheet, type Slot } from './imposition';

SplashScreen.preventAutoHideAsync();

/* ────────────────────────────── theme ────────────────────────────── */

const CYAN = '#00b7ff';
const PINK = '#ff2e93';
const YELLOW = '#ffd400';
const BLACK = '#0b0b0c';
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' }) as string;

function makeTheme(dark: boolean) {
  return {
    dark,
    bg: dark ? '#0b0b0c' : '#ffffff',
    ink: dark ? '#ffffff' : '#0b0b0c',
    card: dark ? '#141416' : '#ffffff',
    work: dark ? '#111113' : '#f0f0ec',
    muted: dark ? '#a1a1aa' : '#555555',
    drop: dark ? '#1c1a0d' : '#fffbe0',
    errBg: dark ? '#3a0d1a' : '#ffe1e8',
    errText: dark ? '#ff9db8' : '#9b0030',
    shadow: dark ? '#ffffff' : '#0b0b0c',
  };
}
type Theme = ReturnType<typeof makeTheme>;
const ThemeCtx = createContext<Theme>(makeTheme(false));
const useT = () => useContext(ThemeCtx);

/* ───────────────────────── building blocks ───────────────────────── */

function Mono({ attrs, ...rest }: any) {
  return <Txt attrs={{ 'font-family': MONO, ...attrs }} {...rest} />;
}

function Shadow({ children, color, offset = 4 }: any) {
  return (
    <View style={{ paddingRight: offset, paddingBottom: offset }}>
      <View style={[styles.shadowLayer, { left: offset, top: offset, backgroundColor: color }]} />
      {children}
    </View>
  );
}

function Panel({ children, shadow, bg, attrs }: any) {
  const t = useT();
  const box = (
    <Box attrs={{ bg: bg ?? t.card, border: '2px', 'border-color': t.ink, p: 4, ...attrs }}>{children}</Box>
  );
  return shadow ? <Shadow color={shadow}>{box}</Shadow> : box;
}

function Tag({ label, bg }: { label: string; bg: string }) {
  return (
    <Box attrs={{ bg, px: 2, py: 1 }}>
      <Mono attrs={{ text: BLACK, size: 'xs', weight: 'bold' }}>{label}</Mono>
    </Box>
  );
}

function Seg({ options, value, onChange }: any) {
  const t = useT();
  return (
    <Row attrs={{ wrap: 'wrap', gap: 2 }}>
      {options.map((o: { id: string; label: string }) => {
        const active = o.id === value;
        return (
          <Btn
            key={o.id}
            onPress={() => onChange(o.id)}
            attrs={{ bg: active ? YELLOW : t.card, border: '2px', 'border-color': t.ink, px: 4, py: 2 }}
          >
            <Mono attrs={{ text: active ? BLACK : t.ink, size: 'sm', weight: 'bold' }}>{o.label}</Mono>
          </Btn>
        );
      })}
    </Row>
  );
}

function Field({ label, ...input }: any) {
  const t = useT();
  return (
    <Col attrs={{ flex: 1, gap: 2, 'min-w': 130 }}>
      <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>{label}</Txt>
      <Box attrs={{ bg: t.bg, border: '2px', 'border-color': t.ink, px: 3 }}>
        <TextInput
          {...input}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={t.muted}
          style={[styles.input, { color: t.ink }]}
        />
      </Box>
    </Col>
  );
}

function Logo({ size = 3 }: { size?: number }) {
  const t = useT();
  return (
    <Col attrs={{ gap: 1 }}>
      <Row attrs={{ gap: 1 }}>
        <Box attrs={{ bg: CYAN, w: size, h: size }} />
        <Box attrs={{ bg: PINK, w: size, h: size }} />
      </Row>
      <Row attrs={{ gap: 1 }}>
        <Box attrs={{ bg: YELLOW, w: size, h: size }} />
        <Box attrs={{ bg: t.ink, w: size, h: size }} />
      </Row>
    </Col>
  );
}

function ErrorBox({ text }: { text: string }) {
  const t = useT();
  return (
    <Box attrs={{ bg: t.errBg, border: '2px', 'border-color': '#9b0030', p: 4 }}>
      <Txt attrs={{ text: t.errText, weight: 'medium' }}>{text}</Txt>
    </Box>
  );
}

function Page({ children, bg }: { children: React.ReactNode; bg?: string }) {
  const t = useT();
  return (
    <ScrollView
      style={[styles.flex, { backgroundColor: bg ?? t.bg }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

/* ───────────────────────── imposition logic (ported from impose.js) ───────────────────────── */

type SizeMode = 'pdf' | 'A6' | 'A5' | 'B5' | 'A4' | 'custom';
type PageOrientation = 'auto' | 'portrait' | 'landscape';
type PresetId = 'plain' | 'inside';
type SourceFile = { name: string; size?: number; b64: string; pages: number; wMm: number; hMm: number };
type Result = { uri: string; b64: string; plan: Plan };

const MM_TO_PT = 72 / 25.4;
const PAGE_PRESETS: Record<string, { w: number; h: number }> = {
  A6: { w: 105, h: 148 },
  A5: { w: 148.5, h: 210 },
  A4: { w: 210, h: 297 },
  B5: { w: 176, h: 250 },
};

const SIZE_OPTIONS = [
  { id: 'pdf', label: 'Same as PDF' },
  { id: 'A6', label: 'A6' },
  { id: 'A5', label: 'A5' },
  { id: 'B5', label: 'B5' },
  { id: 'A4', label: 'A4' },
  { id: 'custom', label: 'Custom…' },
];
const COVER_PRESETS: Array<{ id: PresetId; label: string }> = [
  { id: 'plain', label: 'Plain' },
  { id: 'inside', label: 'Inside-out' },
];

const r1 = (n: number) => Math.round(n * 10) / 10;

async function readPdfBase64(uri: string) {
  if (Platform.OS === 'web') {
    const res = await fetch(uri);
    if (!res.ok) throw new Error(`Could not load the chosen PDF (${res.status}).`);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const comma = text.indexOf(',');
        resolve(comma >= 0 ? text.slice(comma + 1) : text);
      };
      reader.onerror = () => reject(new Error('Could not read that PDF in the browser.'));
      reader.readAsDataURL(blob);
    });
  }

  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
}

function base64ToBlob(base64: string, mime = 'application/pdf') {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

function pageSizeMm(mode: SizeMode, file: SourceFile | null, cw: string, ch: string) {
  if (mode === 'pdf') {
    if (!file) throw new Error('Add a PDF first.');
    return { w: file.wMm, h: file.hMm };
  }
  if (mode === 'custom') {
    const w = parseFloat(cw);
    const h = parseFloat(ch);
    if (!(w > 0) || !(h > 0)) throw new Error('Enter a width and height in mm for the custom page size.');
    return { w, h };
  }
  return PAGE_PRESETS[mode];
}

function presetValues(id: PresetId, n: number) {
  if (n < 2) return { front: '', back: '' };
  if (id === 'inside') return { front: '1-2', back: `${n - 1}-${n}` };
  return { front: '1', back: String(n) };
}

async function buildPdf(srcB64: string, plan: Plan, options: PlanOptions): Promise<string> {
  const out = await PDFDocument.create();
  const srcDoc = await PDFDocument.load(srcB64, { ignoreEncryption: true });
  const embedded = await out.embedPdf(srcDoc, srcDoc.getPageIndices());

  const { stock } = resolveStock(options);
  const sheetW = stock.widthMm * MM_TO_PT;
  const sheetH = stock.heightMm * MM_TO_PT;
  const gutter = (options.gutterMm ?? 0) * MM_TO_PT;
  const bleed = (options.bleedMm ?? 0) * MM_TO_PT;
  const pageW = options.finishedWidthMm * MM_TO_PT;
  const pageH = options.finishedHeightMm * MM_TO_PT;

  const place = (page: any, slot: Slot, form: Form, positionIndex: number) => {
    if (slot.kind !== 'page') return;
    const emb = embedded[slot.sourcePage - 1];
    const scale = Math.min(pageW / emb.width, pageH / emb.height);
    const w = emb.width * scale;
    const h = emb.height * scale;
    const slotW = pageW + bleed * 2;
    const slotH = pageH + bleed * 2;
    const contentW = form.columns * slotW + (form.columns - 1) * gutter;
    const contentH = form.rows * slotH + (form.rows - 1) * gutter;
    const originX = (sheetW - contentW) / 2;
    const originY = (sheetH - contentH) / 2;
    const positionRotation = form.positionRotations?.[positionIndex] ?? 0;
    const totalRotation = ((form.rotation + positionRotation) % 360) as 0 | 180;
    const placedIndex = form.rotation === 180 ? form.positions.length - 1 - positionIndex : positionIndex;
    const col = placedIndex % form.columns;
    const row = Math.floor(placedIndex / form.columns);
    const x = originX + col * (slotW + gutter) + bleed;
    const y = sheetH - originY - (row + 1) * slotH - row * gutter + bleed;
    const drawX = x + (pageW - w) / 2;
    const drawY = y + (pageH - h) / 2;
    page.drawPage(emb, {
      x: totalRotation === 180 ? drawX + w : drawX,
      y: totalRotation === 180 ? drawY + h : drawY,
      width: w,
      height: h,
      rotate: degrees(totalRotation),
    });
  };

  plan.sheets.forEach((sheet) =>
    sheet.forms.forEach((form) => {
      const page = out.addPage([sheetW, sheetH]);
      form.positions.forEach((slot, positionIndex) => place(page, slot, form, positionIndex));
    }),
  );

  out.setTitle('Imposed booklet');
  return out.saveAsBase64();
}

function describeCover(label: string, pages: number[], blank: boolean) {
  if (blank) return `blank ${label}`;
  if (!pages.length) return null;
  return pages.length > 1 ? `${label} printed behind` : `${label} plain`;
}

/* ───────────────────────── imposer state ───────────────────────── */

function useImposer() {
  const [file, setFile] = useState<SourceFile | null>(null);
  const [preset, setPreset] = useState<PresetId>('plain');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [method, setMethod] = useState<BindingMethod>('saddle-stitch');
  const [layout, setLayout] = useState<LayoutId>('folded-4up');
  const [sequenceCount, setSequenceCount] = useState(0);
  const [sequenceCustom, setSequenceCustom] = useState('');
  const [signatureSheets, setSignatureSheets] = useState(4);
  const [signatureCustom, setSignatureCustom] = useState('4');
  const [sizeMode, setSizeMode] = useState<SizeMode>('pdf');
  const [pageOrientation, setPageOrientation] = useState<PageOrientation>('auto');
  const [cw, setCw] = useState('');
  const [ch, setCh] = useState('');
  const [stockMode, setStockMode] = useState<'auto' | 'custom'>('auto');
  const [stockW, setStockW] = useState('');
  const [stockH, setStockH] = useState('');
  const [margin, setMargin] = useState('0');
  const [gutter, setGutter] = useState('0');
  const [bleed, setBleed] = useState('0');
  const [backRotation, setBackRotation] = useState<0 | 180>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [step, setStepRaw] = useState(0);
  const [maxStep, setMaxStep] = useState(0);

  useEffect(() => {
    setResult(null);
  }, [file, front, back, method, layout, sequenceCount, sequenceCustom, signatureSheets, signatureCustom, sizeMode, pageOrientation, cw, ch, stockMode, stockW, stockH, margin, gutter, bleed, backRotation]);

  const setStep = (n: number) => {
    setStepRaw(n);
    setMaxStep((m) => Math.max(m, n));
    setError(null);
  };

  const sizeInfo = useMemo<{ page: { w: number; h: number } | null; sheet: { name: string; widthMm: number; heightMm: number; orientation: string } | null; options: PlanOptions | null; error: string | null }>(() => {
    try {
      let page = pageSizeMm(sizeMode, file, cw, ch);
      if (pageOrientation === 'landscape' && page.h > page.w) page = { w: page.h, h: page.w };
      if (pageOrientation === 'portrait' && page.w > page.h) page = { w: page.h, h: page.w };
      const options: PlanOptions = {
        method,
        layout,
        sequenceCount: sequenceCount === -1 ? (sequenceCustom.trim() ? Number(sequenceCustom) : Number.NaN) : sequenceCount,
        maxSheetsPerSignature: signatureSheets === -1 ? Number(signatureCustom) : signatureSheets,
        backRotation,
        finishedWidthMm: page.w,
        finishedHeightMm: page.h,
        marginMm: Number(margin),
        gutterMm: Number(gutter),
        bleedMm: Number(bleed),
        customStock: stockMode === 'custom' ? { widthMm: Number(stockW), heightMm: Number(stockH) } : null,
      };
      const { stock } = resolveStock(options);
      return { page, sheet: stock, options, error: null };
    } catch (e: any) {
      return { page: null, sheet: null, options: null, error: e.message };
    }
  }, [sizeMode, pageOrientation, file, cw, ch, method, layout, sequenceCount, sequenceCustom, signatureSheets, signatureCustom, stockMode, stockW, stockH, margin, gutter, bleed, backRotation]);

  const live = useMemo<{ plan: Plan | null; error: string | null }>(() => {
    if (!file || !sizeInfo.options) return { plan: null, error: sizeInfo.error };
    try {
      return { plan: planBooklet(file.pages, front, back, sizeInfo.options), error: null };
    } catch (e: any) {
      return { plan: null, error: e.message };
    }
  }, [file, front, back, sizeInfo]);

  const applyPreset = (id: PresetId, pages: number) => {
    const v = presetValues(id, pages);
    setFront(v.front);
    setBack(v.back);
  };

  const choosePreset = (id: PresetId) => {
    setPreset(id);
    applyPreset(id, file?.pages ?? 0);
  };

  const chooseMethod = (value: BindingMethod) => {
    setMethod(value);
    const isFolded = value === 'saddle-stitch' || value === 'section-sewn';
    if (isFolded) setLayout('folded-4up');
    else if (layout.startsWith('folded-')) setLayout('cut-gather-2up');
  };

  const pick = async (): Promise<boolean> => {
    setError(null);
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.[0]) return false;
    const a = res.assets[0];
    try {
      const b64 = await readPdfBase64(a.uri);
      const doc = await PDFDocument.load(b64, { ignoreEncryption: true });
      const { width, height } = doc.getPage(0).getSize();
      setFile({
        name: a.name,
        size: a.size,
        b64,
        pages: doc.getPageCount(),
        wMm: (width * 25.4) / 72,
        hMm: (height * 25.4) / 72,
      });
      applyPreset(preset, doc.getPageCount());
      setStepRaw(0);
      setMaxStep(0);
      return true;
    } catch (e: any) {
      setError('Could not read that PDF: ' + (e?.message ?? 'unknown error'));
      return false;
    }
  };

  const remove = () => {
    setFile(null);
    setError(null);
    setFront('');
    setBack('');
    setStepRaw(0);
    setMaxStep(0);
  };

  const build = async () => {
    if (!file || !live.plan || !sizeInfo.sheet || !sizeInfo.options) return;
    setError(null);
    setBusy(true);
    try {
      await new Promise((r) => setTimeout(r, 60)); // let the "Building…" state paint
      const outB64 = await buildPdf(file.b64, live.plan, sizeInfo.options);
      const base = file.name.replace(/\.pdf$/i, '');

      if (Platform.OS === 'web') {
        const blob = base64ToBlob(outB64, 'application/pdf');
        const uri = URL.createObjectURL(blob);
        setResult({ uri, b64: outB64, plan: live.plan });
        return;
      }

      const uri = `${FileSystem.cacheDirectory}${base}-booklet.pdf`;
      await FileSystem.writeAsStringAsync(uri, outB64, { encoding: FileSystem.EncodingType.Base64 });
      setResult({ uri, b64: outB64, plan: live.plan });
    } catch (e: any) {
      setError(e?.message ?? 'Something went wrong while building the booklet.');
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!result) return;

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const a = document.createElement('a');
      a.href = result.uri;
      a.download = 'booklet.pdf';
      a.click();
      return;
    }

    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(result.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Save booklet PDF' });
    } else {
      setError('Sharing isn’t available on this device.');
    }
  };

  return {
    file, preset, front, back, method, layout, sequenceCount, sequenceCustom, signatureSheets, signatureCustom, sizeMode, pageOrientation, cw, ch, stockMode, stockW, stockH, margin, gutter, bleed, backRotation, busy, error, result, step, maxStep, live, sizeInfo,
    setFront, setBack, setMethod: chooseMethod, setLayout, setSequenceCount, setSequenceCustom, setSignatureSheets, setSignatureCustom, setSizeMode, setPageOrientation, setCw, setCh, setStockMode, setStockW, setStockH, setMargin, setGutter, setBleed, setBackRotation, setStep, choosePreset, pick, remove, build, share,
  };
}
type Imposer = ReturnType<typeof useImposer>;

/* ───────────────────────── page-by-page PDF preview ───────────────────────── */

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174';
const PDF_HTML = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
html,body{margin:0;padding:0;height:100%;background:transparent;overflow:hidden}
body{display:flex;align-items:center;justify-content:center}
canvas{background:#fff;display:none;box-shadow:0 0 0 2px #0b0b0c}
#msg{font:13px monospace;color:#888;text-align:center;padding:16px}
</style></head><body>
<div id="msg">Loading preview…</div><canvas id="c"></canvas>
<script src="${PDFJS}/pdf.min.js"></script>
<script>
(function(){
  function post(o){window.ReactNativeWebView.postMessage(JSON.stringify(o));}
  var msg=document.getElementById('msg'),c=document.getElementById('c'),doc=null,busy=false,want=1;
  if(typeof pdfjsLib==='undefined'){msg.textContent='Preview needs an internet connection.';post({type:'error',message:'pdf.js could not load (offline?)'});return;}
  pdfjsLib.GlobalWorkerOptions.workerSrc='${PDFJS}/pdf.worker.min.js';
  function draw(){
    if(!doc)return; busy=true; var n=want;
    doc.getPage(n).then(function(p){
      var v0=p.getViewport({scale:1});
      var s=Math.min((innerWidth-10)/v0.width,(innerHeight-10)/v0.height);
      var dpr=Math.min(window.devicePixelRatio||1,3);
      var v=p.getViewport({scale:s*dpr});
      c.width=v.width;c.height=v.height;
      c.style.width=(v.width/dpr)+'px';c.style.height=(v.height/dpr)+'px';
      return p.render({canvasContext:c.getContext('2d'),viewport:v}).promise;
    }).then(function(){
      msg.style.display='none';c.style.display='block';busy=false;
      if(want!==n)draw();
    }).catch(function(e){busy=false;post({type:'error',message:String(e&&e.message||e)});});
  }
  window.loadPdf=function(b64){
    msg.style.display='block';msg.textContent='Loading preview…';c.style.display='none';doc=null;
    try{
      var bin=atob(b64),len=bin.length,u=new Uint8Array(len);
      for(var i=0;i<len;i++)u[i]=bin.charCodeAt(i);
      pdfjsLib.getDocument({data:u}).promise.then(function(d){
        doc=d;want=1;post({type:'loaded',pages:d.numPages});draw();
      }).catch(function(e){post({type:'error',message:String(e&&e.message||e)});});
    }catch(e){post({type:'error',message:String(e)});}
  };
  window.showPage=function(n){want=n;if(!busy)draw();};
  post({type:'ready'});
})();
</script></body></html>`;

function PdfPager({
  b64,
  height,
  caption,
  targetPage,
}: {
  b64: string;
  height: number;
  caption: (page: number) => { title: string; sub?: string };
  targetPage?: number;
}) {
  const t = useT();
  const ref = useRef<WebView>(null);
  const [ready, setReady] = useState(false);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setCount(0);
    setPage(1);
    setErr(null);
    if (ready) ref.current?.injectJavaScript(`window.loadPdf(${JSON.stringify(b64)});true;`);
  }, [b64, ready]);

  const go = (n: number) => {
    const next = Math.max(1, Math.min(count, n));
    setPage(next);
    ref.current?.injectJavaScript(`window.showPage(${next});true;`);
  };

  useEffect(() => {
    if (count && targetPage) go(targetPage);
  }, [count, targetPage]);

  const onMessage = (e: any) => {
    try {
      const m = JSON.parse(e.nativeEvent.data);
      if (m.type === 'ready') setReady(true);
      else if (m.type === 'loaded') setCount(m.pages);
      else if (m.type === 'error') setErr(m.message);
    } catch {
      /* ignore */
    }
  };

  const cap = count ? caption(page) : { title: 'Loading…' };
  const navBtn = (icon: string, onPress: () => void, disabled: boolean) => (
    <Btn
      onPress={onPress}
      disabled={disabled}
      attrs={{ bg: t.card, border: '2px', 'border-color': t.ink, w: 12, h: 12, center: true, opacity: disabled ? 40 : 100 }}
    >
      <Ionicons name={icon as any} size={22} color={t.ink} />
    </Btn>
  );

  return (
    <Col attrs={{ gap: 3 }}>
      <Box attrs={{ bg: t.dark ? '#1b1b1f' : '#e4e4df', border: '2px', 'border-color': t.ink }}>
        <View style={{ height }}>
          <WebView
            ref={ref}
            originWhitelist={['*']}
            source={{ html: PDF_HTML }}
            onMessage={onMessage}
            javaScriptEnabled
            scrollEnabled={false}
            bounces={false}
            overScrollMode="never"
            showsVerticalScrollIndicator={false}
            style={[styles.web, { backgroundColor: 'transparent' }]}
          />
        </View>
      </Box>
      {err ? <ErrorBox text={`Preview error: ${err}`} /> : null}
      <Row attrs={{ items: 'center', justify: 'between', gap: 3 }}>
        {navBtn('chevron-back', () => go(page - 1), page <= 1 || !count)}
        <Col attrs={{ flex: 1, items: 'center' }}>
          <Mono attrs={{ text: t.ink, weight: 'bold', size: 'sm' }}>{cap.title}</Mono>
          {cap.sub ? <Mono attrs={{ text: t.muted, size: 'xs' }}>{cap.sub}</Mono> : null}
          {count ? <Mono attrs={{ text: t.muted, size: 'xs' }}>{page} / {count}</Mono> : null}
        </Col>
        {navBtn('chevron-forward', () => go(page + 1), page >= count || !count)}
      </Row>
    </Col>
  );
}

/* ───────────────────────────── Home (dashboard) ───────────────────────────── */

function HomeScreen({ imp, go }: { imp: Imposer; go: (s: ScreenKey) => void }) {
  const t = useT();
  const { file, result } = imp;

  const startNew = async () => {
    const ok = await imp.pick();
    if (ok) go('imposer');
  };
  const jump = (step: number) => {
    imp.setStep(file ? step : 0);
    go('imposer');
  };

  const tile = (icon: string, label: string, sub: string, bg: string, onPress: () => void, disabled?: boolean) => (
    <Btn
      key={label}
      onPress={onPress}
      disabled={disabled}
      attrs={{ flex: 1, 'min-w': 140, bg, border: '2px', 'border-color': t.ink, p: 4, gap: 2, opacity: disabled ? 50 : 100 }}
    >
      <Ionicons name={icon as any} size={26} color={BLACK} />
      <Txt attrs={{ text: BLACK, weight: 'black', size: 'md' }}>{label}</Txt>
      <Mono attrs={{ text: BLACK, size: 'xs' }}>{sub}</Mono>
    </Btn>
  );

  const diagram = [
    { label: 'SHEET 1 · FRONT', pages: [8, 1], bg: CYAN },
    { label: 'SHEET 1 · BACK', pages: [2, 7], bg: CYAN },
    { label: 'SHEET 2 · FRONT', pages: [6, 3], bg: YELLOW },
    { label: 'SHEET 2 · BACK', pages: [4, 5], bg: YELLOW },
  ];

  return (
    <Page>
      <Col attrs={{ gap: 5 }}>
        {file ? (
          <Panel shadow={PINK}>
            <Row attrs={{ items: 'center', gap: 3 }}>
              <Tag label="IN PROGRESS" bg={YELLOW} />
              <Mono attrs={{ text: t.muted, size: 'xs' }}>STEP {imp.step + 1} / 4</Mono>
            </Row>
            <Txt attrs={{ mt: 3, text: t.ink, size: 'xl', weight: 'black' }}>{file.name}</Txt>
            <Mono attrs={{ mt: 1, text: t.muted, size: 'sm' }}>{file.pages} pages · {r1(file.wMm)} × {r1(file.hMm)} mm</Mono>
            <Row attrs={{ mt: 4, gap: 3 }}>
              <Btn onPress={() => go('imposer')} attrs={{ flex: 1, bg: PINK, border: '2px', 'border-color': t.ink, py: 3, center: true }}>
                <Txt attrs={{ text: BLACK, weight: 'bold' }}>Continue</Txt>
              </Btn>
              <Btn onPress={imp.remove} attrs={{ bg: t.card, border: '2px', 'border-color': t.ink, px: 4, py: 3, center: true }}>
                <Ionicons name="trash-outline" size={20} color={t.ink} />
              </Btn>
            </Row>
          </Panel>
        ) : (
          <Shadow color={t.shadow}>
            <Btn onPress={startNew} attrs={{ bg: PINK, border: '2px', 'border-color': t.ink, p: 6, gap: 2 }}>
              <Ionicons name="add-circle" size={36} color={BLACK} />
              <Txt attrs={{ text: BLACK, size: '2xl', weight: 'black' }}>New booklet</Txt>
              <Txt attrs={{ text: BLACK, size: 'sm' }}>Choose a PDF. It stays on your device.</Txt>
            </Btn>
          </Shadow>
        )}

        <Col attrs={{ gap: 3 }}>
          <Mono attrs={{ text: t.muted, size: 'xs', weight: 'bold' }}>QUICK ACTIONS</Mono>
          <Row attrs={{ wrap: 'wrap', gap: 3 }}>
            {tile('document-text', 'Open PDF', 'Pick a file', CYAN, startNew)}
            {tile('albums', 'Covers', 'Front & back', YELLOW, () => jump(1))}
          </Row>
          <Row attrs={{ wrap: 'wrap', gap: 3 }}>
            {tile('resize', 'Page size', 'A6 · A5 · custom', t.card, () => jump(2))}
            {tile('share-outline', 'Last booklet', result ? 'Preview & share' : 'Nothing built yet', t.card, () => jump(3), !result)}
          </Row>
        </Col>

        <Panel shadow={t.dark ? PINK : BLACK}>
          <Row attrs={{ justify: 'between', items: 'center' }}>
            <Mono attrs={{ text: t.ink, size: 'xs', weight: 'bold' }}>HOW IT FOLDS · 8 PAGES</Mono>
            <Mono attrs={{ text: t.muted, size: 'xs' }}>2 SHEETS</Mono>
          </Row>
          <Row attrs={{ mt: 4, wrap: 'wrap', gap: 3 }}>
            {diagram.map((d) => (
              <Col key={d.label} attrs={{ flex: 1, 'min-w': 130, gap: 1 }}>
                <Mono attrs={{ text: t.muted, size: 'xs' }}>{d.label}</Mono>
                <Row>
                  {d.pages.map((p) => (
                    <Box key={p} attrs={{ flex: 1, h: 56, center: true, bg: d.bg, border: '2px', 'border-color': t.ink }}>
                      <Mono attrs={{ text: BLACK, size: 'xl', weight: 'black' }}>{p}</Mono>
                    </Box>
                  ))}
                </Row>
              </Col>
            ))}
          </Row>
          <Mono attrs={{ mt: 3, text: t.muted, size: 'xs' }}>Print double-sided, flip on the short edge, fold in half.</Mono>
        </Panel>
      </Col>
    </Page>
  );
}

/* ───────────────────────────── Imposer (wizard) ───────────────────────────── */

const STEPS = ['PDF', 'Covers', 'Size', 'Build'];

function Stepper({ step, maxStep, setStep }: { step: number; maxStep: number; setStep: (n: number) => void }) {
  const t = useT();
  return (
    <Row attrs={{ gap: 2 }}>
      {STEPS.map((label, i) => {
        const active = i === step;
        const done = i < step;
        const reachable = i <= maxStep;
        const fg = active || done ? BLACK : t.ink;
        return (
          <Btn
            key={label}
            onPress={() => reachable && setStep(i)}
            attrs={{
              flex: 1,
              py: 2,
              center: true,
              gap: 1,
              bg: active ? YELLOW : done ? CYAN : t.card,
              border: '2px',
              'border-color': t.ink,
              opacity: reachable ? 100 : 50,
            }}
          >
            {done ? (
              <Ionicons name="checkmark" size={14} color={BLACK} />
            ) : (
              <Mono attrs={{ text: fg, size: 'xs', weight: 'bold' }}>{`0${i + 1}`}</Mono>
            )}
            <Mono attrs={{ text: fg, size: 'xs', weight: 'bold' }}>{label}</Mono>
          </Btn>
        );
      })}
    </Row>
  );
}

function ImposerScreen({ imp }: { imp: Imposer }) {
  const t = useT();
  const { file, result, step, live, sizeInfo } = imp;
  const scrollRef = useRef<ScrollView>(null);
  const { height: winH } = useWindowDimensions();
  const pagerH = Math.round(Math.min(Math.max(winH * 0.42, 280), 440));
  const [previewSignature, setPreviewSignature] = useState(0);
  const [previewSheet, setPreviewSheet] = useState(0);
  const [previewSide, setPreviewSide] = useState(0);

  useEffect(() => {
    setPreviewSignature(0);
    setPreviewSheet(0);
    setPreviewSide(0);
  }, [result?.uri]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step]);

  useEffect(() => {
    if (result) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 150);
  }, [result]);

  const canNext = step === 0 ? !!file : step === 1 ? !!live.plan : step === 2 ? !!sizeInfo.sheet : false;
  const sum = live.plan?.summary;

  const stat = (label: string, value: string | number, bg: string) => (
    <Box key={label} attrs={{ flex: 1, 'min-w': 120, bg, border: '2px', 'border-color': t.ink, p: 3 }}>
      <Mono attrs={{ text: BLACK, size: 'xs', weight: 'bold' }}>{label}</Mono>
      <Txt attrs={{ text: BLACK, size: '2xl', weight: 'black' }}>{value}</Txt>
    </Box>
  );

  const flat = useMemo(
    () => (result ? result.plan.sheets.flatMap((sheet, sheetIndex) => sheet.forms.map((form, formIndex) => ({ sheet: sheet.label, form, sheetIndex, formIndex }))) : []),
    [result],
  );
  const selectedSignature = previewSignature >= 0 ? result?.plan.signatures[previewSignature] : undefined;
  const cutGatherSheets = result?.plan.sheets.filter((sheet) => sheet.kind === 'body') ?? [];
  const coverSheet = result?.plan.sheets.find((sheet) => sheet.kind === 'cover');
  const selectedSheetList = previewSignature === -1
    ? (coverSheet ? [coverSheet] : [])
    : !result?.plan.layout.startsWith('folded-')
      ? (cutGatherSheets[previewSignature] ? [cutGatherSheets[previewSignature]] : [])
      : selectedSignature?.sheets ?? [];
  const selectedImposedSheet = selectedSheetList[previewSheet];
  const selectedOutputForm = selectedImposedSheet?.forms[previewSide];
  const selectedFlat = selectedImposedSheet
    ? flat.find((item) => item.sheetIndex === result?.plan.sheets.indexOf(selectedImposedSheet) && item.formIndex === previewSide)
    : null;
  const slotText = (slot: Slot) => slot.kind === 'page'
    ? `Page ${slot.sourcePage}`
    : slot.reason === 'signature-padding' ? 'Padding blank' : slot.reason === 'intentional-cover' ? 'Blank cover' : 'Unused position';

  /* step bodies */
  let body: React.ReactNode = null;

  if (step === 0) {
    body = (
      <Col attrs={{ gap: 4 }}>
        <H1 attrs={{ text: t.ink, size: '2xl', weight: 'black' }}>Your PDF</H1>
        {file ? (
          <>
            <Panel shadow={t.dark ? CYAN : BLACK}>
              <Row attrs={{ justify: 'between', items: 'center', gap: 3 }}>
                <Row attrs={{ items: 'center', gap: 3, flex: 1 }}>
                  <Tag label="SOURCE" bg={YELLOW} />
                  <Txt attrs={{ text: t.ink, weight: 'bold', flex: 1 }}>{file.name}</Txt>
                </Row>
                <Btn onPress={imp.remove} attrs={{ bg: t.bg, border: '2px', 'border-color': t.ink, px: 3, py: 1 }}>
                  <Mono attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Remove</Mono>
                </Btn>
              </Row>
              <Mono attrs={{ mt: 3, text: t.muted, size: 'sm' }}>
                {file.pages} pages · {r1(file.wMm)} × {r1(file.hMm)} mm
                {file.size ? ` · ${(file.size / 1024 / 1024).toFixed(1)} MB` : ''}
              </Mono>
            </Panel>
            <PdfPager
              key={file.name + file.b64.length}
              b64={file.b64}
              height={pagerH}
              caption={(n) => ({ title: `Page ${n}`, sub: 'Source preview' })}
            />
          </>
        ) : (
          <Btn
            onPress={imp.pick}
            attrs={{ bg: t.drop, border: '2px', 'border-style': 'dashed', 'border-color': t.ink, p: 8, center: true, gap: 2 }}
          >
            <Ionicons name="cloud-upload-outline" size={34} color={t.ink} />
            <Txt attrs={{ text: t.ink, size: 'lg', weight: 'bold' }}>Tap to choose a PDF</Txt>
            <Txt attrs={{ text: t.muted, size: 'sm' }}>PDF only. It stays on your device.</Txt>
          </Btn>
        )}
      </Col>
    );
  } else if (step === 1) {
    body = (
      <Col attrs={{ gap: 4 }}>
        <H1 attrs={{ text: t.ink, size: '2xl', weight: 'black' }}>Covers</H1>
        <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Preset</Txt>
        <Seg options={COVER_PRESETS} value={imp.preset} onChange={imp.choosePreset} />
        <Txt attrs={{ text: t.muted, size: 'sm' }}>
          A preset only fills in the two fields below. You can edit front and back separately afterwards.
        </Txt>
        <Row attrs={{ gap: 3, wrap: 'wrap' }}>
          <Field label="Front cover page(s)" value={imp.front} onChangeText={imp.setFront} placeholder="e.g. 1" />
          <Field label="Back cover page(s)" value={imp.back} onChangeText={imp.setBack} placeholder="e.g. 26" />
        </Row>
        <Txt attrs={{ text: t.muted, size: 'sm' }}>
          One page (26) is outside only. Two pages (25-26) are outside + inside. Mix freely, for example front 1-2 with back 26. Type “blank” for a cover with no page.
        </Txt>
        <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Logical pages in this sequence</Txt>
        <Seg
          options={[{ id: 0, label: 'All inside pages' }, { id: 4, label: '4 pages' }, { id: 8, label: '8 pages' }, { id: 16, label: '16 pages' }, { id: -1, label: 'Custom' }]}
          value={imp.sequenceCount}
          onChange={(value: number) => imp.setSequenceCount(value)}
        />
        {imp.sequenceCount === -1 ? <Field label="Pages in sequence" value={imp.sequenceCustom} onChangeText={imp.setSequenceCustom} keyboardType="number-pad" /> : null}
        <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Binding method</Txt>
        <Seg
          options={[
            { id: 'saddle-stitch', label: 'Saddle stitch' }, { id: 'section-sewn', label: 'Section sewn' },
            { id: 'perfect-bound', label: 'Perfect bound' }, { id: 'side-stitch', label: 'Side stitch' },
            { id: 'wire-o', label: 'Wire-O' }, { id: 'spiral', label: 'Spiral' }, { id: 'comb', label: 'Comb' },
          ]}
          value={imp.method}
          onChange={(value: BindingMethod) => imp.setMethod(value)}
        />
        {imp.method === 'saddle-stitch' || imp.method === 'section-sewn' ? (
          <>
            <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Folded layout · page positions per side</Txt>
            <Seg options={[
              { id: 'folded-4up', label: '4 pages/sheet · 2 positions/side' },
              { id: 'folded-8up', label: '8 pages/sheet · head-to-head · 4 positions/side' },
              { id: 'folded-16up', label: '16 pages/sheet · 8 positions/side' },
            ]} value={imp.layout} onChange={(value: LayoutId) => imp.setLayout(value)} />
            <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Maximum sheets in each signature</Txt>
            <Seg
              options={[{ id: 1, label: '1 sheet' }, { id: 2, label: '2 sheets' }, { id: 4, label: '4 sheets' }, { id: 8, label: '8 sheets' }, { id: 12, label: '12 sheets' }, { id: -1, label: 'Custom' }]}
              value={imp.signatureSheets}
              onChange={(value: number) => imp.setSignatureSheets(value)}
            />
            {imp.signatureSheets === -1 ? <Field label="Sheets per signature (1–32)" value={imp.signatureCustom} onChangeText={imp.setSignatureCustom} keyboardType="number-pad" /> : null}
            <Txt attrs={{ text: t.muted, size: 'xs' }}>Counts are total logical pages on both sides of each sheet. 4, 8, and 16 page folds use 2, 4, and 8 positions per side.</Txt>
          </>
        ) : (
          <>
            <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Cut-and-gather layout</Txt>
            <Seg
              options={[{ id: 'cut-gather-2up', label: '2-up · 2 positions/side' }, { id: 'cut-gather-4up', label: '4-up · 4 positions/side' }, { id: 'cut-gather-8up', label: '8-up · 8 positions/side' }, { id: 'cut-gather-16up', label: '16-up · 16 positions/side' }]}
              value={imp.layout}
              onChange={(value: LayoutId) => imp.setLayout(value)}
            />
            <Txt attrs={{ text: t.muted, size: 'xs' }}>Each position forms a page pile. Cut, stack, then gather the piles in grid order.</Txt>
          </>
        )}
        {live.error ? (
          <ErrorBox text={live.error} />
        ) : sum ? (
          <Panel bg={t.work}>
            <Mono attrs={{ text: t.ink, size: 'xs', weight: 'bold' }}>LIVE PLAN</Mono>
            <Mono attrs={{ mt: 2, text: t.ink, size: 'sm' }}>
              {sum.originalPages} source pages · {sum.sequencePages} inside pages in sequence · {sum.signatureCount} signatures · {sum.physicalSheets} press sheets
            </Mono>
            <Mono attrs={{ mt: 1, text: t.muted, size: 'xs' }}>Press forms: {sum.pressForms} ({sum.frontForms} front + {sum.backForms} back) · padding blanks: {sum.paddingBlanks} · blank cover positions: {sum.blankCoverPositions}{sum.omittedBodyPages ? ` · not in sequence: ${sum.omittedBodyPages}` : ''}</Mono>
          </Panel>
        ) : null}
      </Col>
    );
  } else if (step === 2) {
    body = (
      <Col attrs={{ gap: 4 }}>
        <H1 attrs={{ text: t.ink, size: '2xl', weight: 'black' }}>Page size</H1>
        <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Size of each page</Txt>
        <Seg options={SIZE_OPTIONS} value={imp.sizeMode} onChange={imp.setSizeMode} />
        <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Finished-page orientation</Txt>
        <Seg options={[{ id: 'auto', label: 'From PDF / preset' }, { id: 'portrait', label: 'Portrait' }, { id: 'landscape', label: 'Landscape' }]} value={imp.pageOrientation} onChange={imp.setPageOrientation} />
        {imp.sizeMode === 'custom' ? (
          <Row attrs={{ gap: 3, wrap: 'wrap' }}>
            <Field label="Width (mm)" value={imp.cw} onChangeText={imp.setCw} keyboardType="decimal-pad" />
            <Field label="Height (mm)" value={imp.ch} onChangeText={imp.setCh} keyboardType="decimal-pad" />
          </Row>
        ) : null}
        {sizeInfo.page && sizeInfo.sheet ? (
          <Panel bg={t.work}>
            <Mono attrs={{ text: t.ink, size: 'xs', weight: 'bold' }}>SHEET</Mono>
            <Mono attrs={{ mt: 2, text: t.ink, size: 'sm' }}>
              Finished page {r1(sizeInfo.page.w)} × {r1(sizeInfo.page.h)} mm · {live.plan?.summary.grid.columns} × {live.plan?.summary.grid.rows} grid · {live.plan?.summary.grid.pagesPerForm} positions per form
              {' '}→ {sizeInfo.sheet.name} {r1(sizeInfo.sheet.widthMm)} × {r1(sizeInfo.sheet.heightMm)} mm {sizeInfo.sheet.orientation}
            </Mono>
          </Panel>
        ) : sizeInfo.error ? (
          <Mono attrs={{ text: t.muted, size: 'sm' }}>{sizeInfo.error}</Mono>
        ) : null}
        <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Press stock</Txt>
        <Seg options={[{ id: 'auto', label: 'Smallest fitting A stock' }, { id: 'custom', label: 'Custom sheet' }]} value={imp.stockMode} onChange={imp.setStockMode} />
        {imp.stockMode === 'custom' ? (
          <Row attrs={{ gap: 3, wrap: 'wrap' }}>
            <Field label="Sheet width (mm)" value={imp.stockW} onChangeText={imp.setStockW} keyboardType="decimal-pad" />
            <Field label="Sheet height (mm)" value={imp.stockH} onChangeText={imp.setStockH} keyboardType="decimal-pad" />
          </Row>
        ) : null}
        <Row attrs={{ gap: 3, wrap: 'wrap' }}>
          <Field label="Margin (mm)" value={imp.margin} onChangeText={imp.setMargin} keyboardType="decimal-pad" />
          <Field label="Gutter (mm)" value={imp.gutter} onChangeText={imp.setGutter} keyboardType="decimal-pad" />
          <Field label="Bleed clearance (mm)" value={imp.bleed} onChangeText={imp.setBleed} keyboardType="decimal-pad" />
        </Row>
        <Txt attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Duplex back orientation</Txt>
        <Seg options={[{ id: 0, label: 'Upright (0°)' }, { id: 180, label: 'Rotate 180°' }]} value={imp.backRotation} onChange={(value: 0 | 180) => imp.setBackRotation(value)} />
      </Col>
    );
  } else {
    const covers = sum
      ? [describeCover('front cover', sum.frontCover, sum.frontBlank), describeCover('back cover', sum.backCover, sum.backBlank)]
          .filter(Boolean)
          .join(', ') || 'no covers'
      : '';
    body = (
      <Col attrs={{ gap: 4 }}>
        <H1 attrs={{ text: t.ink, size: '2xl', weight: 'black' }}>Build</H1>
        {sum ? (
          <>
            <Row attrs={{ wrap: 'wrap', gap: 3 }}>
              {stat('ORIGINAL PAGES', sum.originalPages, CYAN)}
              {stat('INSIDE PAGES', sum.logicalSequencePages, YELLOW)}
              {stat('SIGNATURES', sum.signatureCount, YELLOW)}
              {stat('PADDING BLANKS', sum.paddingBlanks, PINK)}
              {stat('BLANK COVER POSITIONS', sum.blankCoverPositions, '#ffffff')}
              {stat('PHYSICAL SHEETS', sum.physicalSheets, CYAN)}
              {stat('BODY SHEETS', sum.bodySheets, PINK)}
              {stat('FRONT / BACK FORMS', `${sum.frontForms} / ${sum.backForms}`, '#ffffff')}
              {stat('UNUSED POSITIONS', sum.unusedFormPositions, YELLOW)}
            </Row>
            <Mono attrs={{ text: t.muted, size: 'sm' }}>Covers: {covers}. {sum.assembly}</Mono>
            <Mono attrs={{ text: t.muted, size: 'xs' }}>
              {sum.grid.columns} × {sum.grid.rows} grid · {sum.grid.pagesPerForm} positions per form · {sum.sheet.name} {r1(sum.sheet.widthMm)} × {r1(sum.sheet.heightMm)} mm · {sum.pressForms} printed forms
              {sum.signatureCount ? ` · sheets/signature ${sum.sheetsPerSignature.join(' + ')}` : ''}
            </Mono>
          </>
        ) : null}
        {live.error ? <ErrorBox text={live.error} /> : null}

        {result ? (
          <Col attrs={{ gap: 3 }}>
            <Row attrs={{ items: 'center', gap: 3 }}>
              <Tag label="RESULT" bg={CYAN} />
              <H2 attrs={{ text: t.ink, size: 'xl', weight: 'black' }}>Your booklet</H2>
            </Row>
            <Col attrs={{ gap: 2 }}>
              <Mono attrs={{ text: t.ink, size: 'xs', weight: 'bold' }}>{result.plan.layout.startsWith('folded-') ? 'SIGNATURE / COVER' : 'FORM / COVER'}</Mono>
              <Seg
                options={[
                  ...(coverSheet ? [{ id: -1, label: 'Cover' }] : []),
                  ...(result.plan.layout.startsWith('folded-')
                    ? result.plan.signatures.map((signature, index) => ({ id: index, label: `Signature ${signature.index}` }))
                    : cutGatherSheets.map((sheet, index) => ({ id: index, label: `Form ${index + 1}` }))),
                ]}
                value={previewSignature}
                onChange={(value: number) => { setPreviewSignature(value); setPreviewSheet(0); setPreviewSide(0); }}
              />
              {selectedSheetList.length > 1 ? (
                <>
                  <Mono attrs={{ text: t.ink, size: 'xs', weight: 'bold' }}>SHEET IN SIGNATURE</Mono>
                  <Seg
                    options={selectedSheetList.map((sheet, index) => ({ id: index, label: `Sheet ${index + 1}` }))}
                    value={previewSheet}
                    onChange={(value: number) => { setPreviewSheet(value); setPreviewSide(0); }}
                  />
                </>
              ) : null}
              <Seg
                options={[{ id: 0, label: 'Front' }, { id: 1, label: 'Back' }]}
                value={previewSide}
                onChange={(value: number) => setPreviewSide(value)}
              />
              {selectedOutputForm ? (
                <Mono attrs={{ text: t.muted, size: 'sm' }}>
              {selectedImposedSheet?.label} · {selectedOutputForm.name}: {selectedOutputForm.positions.map((slot, index) => `${index + 1}: ${slotText(slot)}${selectedOutputForm.positionRotations[index] ? ' ↻180°' : ''}`).join(' · ')}
                </Mono>
              ) : null}
            </Col>
            <PdfPager
              key={result.uri + result.b64.length}
              b64={result.b64}
              height={pagerH}
              targetPage={selectedFlat ? selectedFlat.sheetIndex * 2 + selectedFlat.formIndex + 1 : 1}
              caption={(n) => {
                const f = flat[n - 1];
                if (!f) return { title: `Form ${n}` };
                const positions = f.form.positions.map((slot, index) => `${index + 1}: ${slotText(slot)}`).join(' · ');
                return { title: `${f.sheet} · ${f.form.name}`, sub: positions };
              }}
            />
            <Txt attrs={{ text: t.muted, size: 'sm' }}>
              Pages are embedded as vector content, not images, so text and line art stay sharp.
            </Txt>
          </Col>
        ) : (
          <Panel bg={t.work}>
            <Txt attrs={{ text: t.muted, size: 'sm' }}>
              Tap “Build & preview” to impose the PDF, then flip through every printed side before you share it.
            </Txt>
          </Panel>
        )}
      </Col>
    );
  }

  /* footer actions */
  const primaryLabel =
    step < 3 ? 'Next' : imp.busy ? 'Building…' : result ? 'Save / share PDF' : 'Build & preview';
  const primaryDisabled = step < 3 ? !canNext : imp.busy || !live.plan || !sizeInfo.sheet;
  const primaryPress = () => {
    if (step < 3) imp.setStep(step + 1);
    else if (result) imp.share();
    else imp.build();
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        ref={scrollRef}
        style={[styles.flex, { backgroundColor: t.work }]}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Stepper step={step} maxStep={imp.maxStep} setStep={imp.setStep} />
        <Box attrs={{ mt: 5 }}>
          {body}
          {imp.error ? (
            <Box attrs={{ mt: 4 }}>
              <ErrorBox text={imp.error} />
            </Box>
          ) : null}
        </Box>
      </ScrollView>

      <Row attrs={{ bg: t.bg, border: '2px', 'border-color': t.ink, p: 3, gap: 3 }}>
        {step > 0 ? (
          <Btn onPress={() => imp.setStep(step - 1)} attrs={{ flex: 1, bg: t.card, border: '2px', 'border-color': t.ink, py: 3, center: true }}>
            <Txt attrs={{ text: t.ink, weight: 'bold' }}>Back</Txt>
          </Btn>
        ) : null}
        <Btn
          onPress={primaryPress}
          disabled={primaryDisabled}
          attrs={{
            flex: 2,
            bg: step === 3 && result ? YELLOW : PINK,
            border: '2px',
            'border-color': t.ink,
            py: 3,
            center: true,
            opacity: primaryDisabled ? 50 : 100,
          }}
        >
          <Txt attrs={{ text: BLACK, weight: 'bold' }}>{primaryLabel}</Txt>
        </Btn>
      </Row>
    </KeyboardAvoidingView>
  );
}

/* ───────────────────────────── Menu (settings list) ───────────────────────────── */

const DOCS: Record<string, { title: string; icon: string; body: string }> = {
  about: {
    title: 'About',
    icon: 'information-circle',
    body: 'Foldwise turns a PDF into printer spreads you can fold and bind. Set covers, choose page dimensions, and split long jobs into smaller signatures. Preview every spread before sharing a vector PDF; your document stays on your device.',
  },
  privacy: {
    title: 'Privacy',
    icon: 'shield-checkmark',
    body: 'Everything runs locally on your device. Your document is never sent to a server.',
  },
  terms: { title: 'Terms', icon: 'document-text', body: 'Review the generated spreads and confirm your paper size, duplex settings, margins, and binding method before printing. Printer and production requirements vary. Foldwise is provided as-is, and you remain responsible for checking the final output.' },
};

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useT();
  const items = React.Children.toArray(children);
  return (
    <Col attrs={{ gap: 2 }}>
      <Mono attrs={{ text: t.muted, size: 'xs', weight: 'bold' }}>{title}</Mono>
      <Box attrs={{ bg: t.card, border: '2px', 'border-color': t.ink }}>
        {items.map((c, i) => (
          <View key={i}>
            {i > 0 ? <View style={[styles.divider, { backgroundColor: t.ink }]} /> : null}
            {c}
          </View>
        ))}
      </Box>
    </Col>
  );
}

function Item({ icon, label, onPress, right }: { icon: string; label: string; onPress?: () => void; right?: React.ReactNode }) {
  const t = useT();
  return (
    <Btn onPress={onPress} attrs={{ px: 4, py: 4 }}>
      <Row attrs={{ items: 'center', justify: 'between', w: 'full' }}>
        <Row attrs={{ items: 'center', gap: 3 }}>
          <Ionicons name={icon as any} size={20} color={t.ink} />
          <Txt attrs={{ text: t.ink, weight: 'bold', size: 'md' }}>{label}</Txt>
        </Row>
        {right ?? <Ionicons name="chevron-forward" size={18} color={t.ink} />}
      </Row>
    </Btn>
  );
}

function MenuScreen({ dark, setDark }: { dark: boolean; setDark: (v: boolean) => void }) {
  const t = useT();
  const [doc, setDoc] = useState<string | null>(null);

  if (doc) {
    const d = DOCS[doc];
    return (
      <Page>
        <Col attrs={{ gap: 4 }}>
          <Btn onPress={() => setDoc(null)} attrs={{ bg: t.card, border: '2px', 'border-color': t.ink, px: 3, py: 2, self: 'start' }}>
            <Row attrs={{ items: 'center', gap: 2 }}>
              <Ionicons name="chevron-back" size={16} color={t.ink} />
              <Mono attrs={{ text: t.ink, size: 'sm', weight: 'bold' }}>Menu</Mono>
            </Row>
          </Btn>
          <H1 attrs={{ text: t.ink, size: '3xl', weight: 'black' }}>{d.title}</H1>
          <Panel shadow={t.shadow}>
            <Txt attrs={{ text: t.ink, size: 'md' }}>{d.body}</Txt>
          </Panel>
        </Col>
      </Page>
    );
  }

  return (
    <Page>
      <Col attrs={{ gap: 5 }}>
        <Group title="APPEARANCE">
          <Item
            icon={dark ? 'moon' : 'sunny'}
            label="Dark mode"
            onPress={() => setDark(!dark)}
            right={
              <Switch
                value={dark}
                onValueChange={setDark}
                trackColor={{ false: '#c9c9c4', true: PINK }}
                thumbColor="#ffffff"
              />
            }
          />
        </Group>

        <Group title="INFO">
          {Object.keys(DOCS).map((k) => (
            <Item key={k} icon={DOCS[k].icon} label={DOCS[k].title} onPress={() => setDoc(k)} />
          ))}
        </Group>

        <Col attrs={{ items: 'center', gap: 2, mt: 2 }}>
          <Logo />
          <Mono attrs={{ text: t.muted, size: 'xs' }}>Foldwise — booklet imposition on your device.</Mono>
        </Col>
      </Col>
    </Page>
  );
}

/* ───────────────────────────── app shell ───────────────────────────── */

type ScreenKey = 'home' | 'imposer' | 'menu';
const TABS: Array<{ id: ScreenKey; label: string; icon: string; title: string }> = [
  { id: 'home', label: 'Home', icon: 'home', title: 'Foldwise' },
  { id: 'imposer', label: 'Imposer', icon: 'book', title: 'Imposer' },
  { id: 'menu', label: 'Menu', icon: 'settings', title: 'Menu' },
];

function Shell() {
  const scheme = useColorScheme();
  const [dark, setDark] = useState(scheme === 'dark');
  const [screen, setScreen] = useState<ScreenKey>('home');
  const [showSplash, setShowSplash] = useState(true);
  const imp = useImposer();
  const t = makeTheme(dark);
  const current = TABS.find((x) => x.id === screen)!;

  useEffect(() => {
    const timer = setTimeout(() => setShowSplash(false), 1400);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!showSplash) SplashScreen.hideAsync().catch(() => undefined);
  }, [showSplash]);

  return (
    <ThemeCtx.Provider value={t}>
      <SafeAreaView style={[styles.flex, { backgroundColor: t.bg }]} edges={['top', 'bottom']}>
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={t.bg} />

        {/* app bar */}
        <Box attrs={{ bg: t.bg, border: '2px', 'border-color': t.ink, px: 4, py: 3 }}>
          <Row attrs={{ justify: 'between', items: 'center' }}>
            <Row attrs={{ items: 'center', gap: 3 }}>
              {screen === 'home' ? <Logo /> : null}
              <Txt attrs={{ text: t.ink, size: 'xl', weight: 'black' }}>{current.title}</Txt>
            </Row>
            <Btn
              onPress={() => setDark(!dark)}
              attrs={{ border: '2px', 'border-color': t.ink, w: 10, h: 10, center: true, bg: t.bg }}
            >
              <Ionicons name={dark ? 'moon' : 'sunny'} size={20} color={dark ? YELLOW : t.ink} />
            </Btn>
          </Row>
        </Box>

        {/* screen */}
        <View style={styles.flex}>
          {screen === 'home' && <HomeScreen imp={imp} go={setScreen} />}
          {screen === 'imposer' && <ImposerScreen imp={imp} />}
          {screen === 'menu' && <MenuScreen dark={dark} setDark={setDark} />}
        </View>

        {/* tab bar */}
        <Row attrs={{ bg: t.bg, border: '2px', 'border-color': t.ink }}>
          {TABS.map((tab) => {
            const active = screen === tab.id;
            const fg = active ? BLACK : t.ink;
            return (
              <Btn
                key={tab.id}
                onPress={() => setScreen(tab.id)}
                attrs={{ flex: 1, py: 2, center: true, gap: 1, bg: active ? YELLOW : t.bg }}
              >
                <Ionicons name={(active ? tab.icon : `${tab.icon}-outline`) as any} size={22} color={fg} />
                <Mono attrs={{ text: fg, size: 'xs', weight: 'bold', uppercase: true }}>{tab.label}</Mono>
              </Btn>
            );
          })}
        </Row>

        {showSplash ? (
          <View style={[styles.splash, { backgroundColor: t.bg }]}>
            <Logo size={14} />
            <Txt attrs={{ mt: 4, text: t.ink, size: '3xl', weight: 'black' }}>Foldwise</Txt>
          </View>
        ) : null}
      </SafeAreaView>
    </ThemeCtx.Provider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <Shell />
    </SafeAreaProvider>
  );
}

/* Only what atomattr can't express on RN primitives lives here. */
const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 24 },
  shadowLayer: { position: 'absolute', right: 0, bottom: 0 },
  input: { paddingVertical: 12, fontSize: 15, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
  web: { flex: 1, backgroundColor: 'transparent' },
  divider: { height: 2 },
  splash: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', zIndex: 20 },
});
