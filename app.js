/* =====================================================================
 * SIMTESIS — frontend (vanilla JS, tanpa build)
 * Magister Teknik Sipil, Universitas Janabadra
 * ===================================================================== */
(function () {
  'use strict';

  var CFG = window.SIMTESIS_CONFIG || {};
  var S = {
    token: localStorage.getItem('simtesis_token') || '',
    user: safeJSON(localStorage.getItem('simtesis_user')),
    meta: null, D: null, open: new Set(), openFor: null
  };
  var app = document.getElementById('app');

  // ------------------------------------------------------------ helpers
  function safeJSON(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safeUrl(u) { return /^https?:\/\//i.test(u || '') ? u : '#'; }
  function fmt(iso) {
    if (!iso) return '-';
    var d = new Date(iso); if (isNaN(d)) return esc(iso);
    return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function fmtD(iso) {
    if (!iso) return '-';
    var d = new Date(iso); if (isNaN(d)) return esc(iso);
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function fmtSize(b) { b = Number(b || 0); if (!b) return ''; return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  // ------------------------------------------------------------ SK Pembimbing (PDF dibuat di browser: pdfmake + sk.js)
  var pustakaSK = null;
  function muatSkrip(src) {
    return new Promise(function (ok, gagal) {
      var sc = document.createElement('script'); sc.src = src; sc.onload = ok;
      sc.onerror = function () { gagal(new Error('Gagal memuat ' + src.split('?')[0] + '. Periksa berkas tersebut sudah diunggah ke repo GitHub.')); };
      document.head.appendChild(sc);
    });
  }
  function siapkanPustakaSK() {
    if (!pustakaSK) {
      var v = '?v=' + VERSI_ASET;
      pustakaSK = muatSkrip('pdfmake.min.js' + v).then(function () { return muatSkrip('Times.js' + v); }).then(function () { return muatSkrip('Helvetica.js' + v); }).then(function () { return muatSkrip('sk.js' + v); })
        .catch(function (e) { pustakaSK = null; throw e; });
    }
    return pustakaSK;
  }
  function unduhSK(tesisId, ke, btn) {
    var kerja = function () {
      return Promise.all([api('dataSK', { tesis_id: tesisId, ke: ke }), siapkanPustakaSK()]).then(function (r) {
        var d = r[0], doc = window.pdfMake.createPdf(window.SKPDF.docSK(d)), nama = window.SKPDF.namaBerkas(d);
        return Promise.resolve(doc.download(nama)).then(function () {
          toast('SK ' + (d.perpanjangan ? 'perpanjangan ' : '') + 'No. ' + d.nomor + (d.ttd ? ' (bertanda tangan elektronik)' : d.statusTtd ? ' (DRAF, menunggu tanda tangan)' : '') + ' diunduh.', 'ok');
          if (S.user.role === 'admin') doc.getBase64().then(function (b64) { return api('arsipSK', { tesis_id: tesisId, ke: ke, base64: b64 }); }).catch(function () { });
          return true;
        });
      });
    };
    return btn ? busy(btn, kerja) : kerja().catch(function (e) { toast(e.message, 'err'); });
  }
  function modalSKSiap(D, ke) {
    var r = (D.durasi && D.durasi.riwayat || []).filter(function (x) { return x.ke === ke; })[0];
    if (!r) return;
    modal('<h3>' + (ke > 1 ? 'SK perpanjangan siap' : 'SK Pembimbing siap') + '</h3>' +
      '<p>' + esc(D.mahasiswa.nama) + ' (' + esc(D.mahasiswa.username || D.mahasiswa.nim || '') + ')<br>Nomor <b>' + esc(r.nomor_sk || '—') + '</b>, tanggal ' + fmtD(r.tgl_sk) + '.</p>' +
      (ttdOf(D, 'SK:' + ke) ? '<p class="small"><span class="ttd-chip ttd-wait">✍ Diajukan ke pejabat</span> SK otomatis diajukan untuk ditandatangani secara elektronik. Sebelum ditandatangani, PDF berupa <b>DRAF</b>; mahasiswa dan dosen dapat mengunduh SK setelah ditandatangani.</p>' : '') +
      '<p class="small muted">PDF mengikuti template Keputusan Dekan. Salinannya juga tersimpan di folder SIMTESIS/SK Pembimbing di Google Drive.</p>' +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Nanti</button>' +
      '<button type="button" class="btn primary" id="btnUnduhSKModal" data-busy="Menyiapkan PDF…">⬇ Unduh SK (PDF)</button></div>');
    var b = $('#btnUnduhSKModal');
    b.onclick = function () { unduhSK(D.tesis.id, ke, b).then(function (ok) { if (ok) { var m = $('#modal'); m.hidden = true; m.innerHTML = ''; } }); };
  }
  function hariID(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay()] : ''; }
  function hariIni() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }
  function go(h) { if (location.hash === h) router(); else location.hash = h; }

  var STATUS = {
    SELESAI: 'Selesai', MENUNGGU: 'Menunggu persetujuan', REVISI: 'Perlu revisi', BERJALAN: 'Sedang berjalan',
    TERKUNCI: 'Belum terbuka', DILEWATI: 'Tidak diperlukan', LULUS: 'Semua tahap selesai', BELUM: 'Belum mengisi'
  };
  var PERAN = { mahasiswa: 'Mahasiswa', pembimbing1: 'Pembimbing 1', pembimbing2: 'Pembimbing 2', admin: 'Admin Prodi', dosen: 'Dosen', pimpinan: 'Pimpinan', pejabat: 'Pejabat' };


  /** Kotak bukti pembayaran perpanjangan SK periode berikutnya (mahasiswa & admin). */
  function bayarBox(D, du, isAdmin) {
    var bb = du.bayarBerikut;
    if (!bb || du.level === 'kosong') return '';
    var isMhs = D.akses === 'mahasiswa', tampil = (isAdmin || isMhs) && (du.level === 'merah' || du.level === 'lewat' || !!bb.berkas);
    if (!tampil) return '';
    var b = bb.berkas;
    return '<div class="bayar-box' + (b ? ' ada' : '') + '" style="grid-column:1/-1"><div class="grow"><b>Perpanjangan SK periode ke-' + bb.ke + '</b> · Bukti pembayaran: ' +
      (b ? '<a href="' + esc(b.url) + '" target="_blank" rel="noopener">✔ ' + esc(b.nama) + '</a> <span class="small muted">(' + fmt(b.waktu) + ')</span>' +
        (isMhs ? '<div class="small muted">Menunggu program studi memperbarui SK.</div>' : '') :
        '<span class="bad-t">belum diunggah</span>' + (isMhs ? '<div class="small muted">Masa SK ' + (du.perluPerpanjangan ? 'sudah habis' : 'hampir habis') + '. Unggah bukti pembayaran agar prodi dapat memperpanjang SK pembimbing.</div>' :
          '<div class="small muted">Diperlukan sebelum SK diperbarui.</div>')) + '</div>' +
      ((isMhs || isAdmin) ? '<button class="btn sm' + (b ? ' ghost' : ' primary') + '" data-bayar-sk="' + bb.ke + '">' + (b ? 'Ganti bukti' : (isAdmin ? '⬆ Unggah atas nama mahasiswa' : '⬆ Unggah bukti pembayaran')) + '</button>' : '') + '</div>';
  }
  function modalBayarSK(tesisId, ke, namaMhs, selesai) {
    modal('<h3>Bukti pembayaran perpanjangan SK</h3><p class="small muted" style="margin-top:-4px">' + esc(namaMhs) + ' · periode SK ke-' + ke + '</p><form>' +
      '<div class="field"><label class="f">Berkas (PDF/JPG/PNG, maks. ' + S.meta.maksMB + ' MB)</label><input type="file" name="berkas" accept=".pdf,.jpg,.jpeg,.png"></div>' +
      '<div class="field"><label class="f">atau tautan Google Drive</label><input type="url" name="url" placeholder="https://drive.google.com/…"></div>' +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Mengunggah…">Kirim</button></div></form>',
      function (d) {
        var f = $('#modal input[name=berkas]').files[0], url = String(d.url || '').trim();
        if (!f && !url) return Promise.reject(new Error('Pilih berkas atau isi tautan.'));
        var kirim = function (extra) { return api('unggah', Object.assign({ tesis_id: tesisId, tahap: 0, jenis: 'BAYAR_SK' + ke }, extra)); };
        var p = f ? readFileB64(f).then(function (b64) { return kirim({ nama: f.name, mime: f.type, base64: b64 }); }) : kirim({ url: url });
        return p.then(function (nd) { selesai(nd); toast('Bukti pembayaran perpanjangan SK terkirim.', 'ok'); });
      });
  }
  /** Popup cek sebelum pembimbing menyetujui: tahap 2/3 → seminar sudah dilaksanakan (dengan tanggal); tahap 4 → naskah & bahan ujian lengkap. */
  function modalKonfirmasiTahap(D, n, isi) {
    var t = D.tesis, P = D.progres.tahap[n - 1], nama = stageName(n), sem = n === 2 ? 'seminar proposal' : 'seminar hasil';
    var lanjut = n < 5 ? (D.progres.tahap[n] && D.progres.tahap[n].status === 'DILEWATI' ? stageName(n + 2) : stageName(n + 1)) : '';
    var h = '<h3>Setujui tahap ' + esc(nama) + '?</h3><p class="small muted" style="margin-top:-4px">' + esc(D.mahasiswa.nama) + ' (' + esc(D.mahasiswa.username) + ')</p><form>';
    if (n === 2 || n === 3) {
      var tgl = (n === 2 ? t.tgl_sempro : t.tgl_semhas) || '';
      h += '<div class="cek-box"><div class="cek-judul">Cek sebelum menyetujui</div>' +
        '<p class="small" style="margin:0 0 10px">Tahap ini hanya disetujui <b>bila ' + sem + ' sudah dilaksanakan</b>. Setelah disetujui kedua pembimbing, mahasiswa lanjut ke <b>' + esc(lanjut) + '</b>.</p>' +
        '<div class="field"><label class="f">Tanggal pelaksanaan ' + sem + '</label><input type="date" name="tgl_seminar" required value="' + esc(tgl) + '" max="' + hariIni() + '"' + (t.tgl_sk ? ' min="' + esc(t.tgl_sk) + '"' : '') + '>' +
        (tgl ? '<div class="hint">Sudah diisi pembimbing lain; ubah bila tidak sesuai.</div>' : '') + '</div>' +
        '<label class="cek-item"><input type="checkbox" name="konfirmasi" required> <span>Saya menyatakan <b>' + sem + ' telah dilaksanakan</b> dan mahasiswa siap melanjutkan ke tahap berikutnya.</span></label></div>';
    } else {
      var jal = t.jalur, wajib = docsFor(4, jal).filter(function (x) { return x.wajib; });
      var ada = function (j) { return D.berkas.some(function (b) { return b.tahap === 4 && b.jenis === j; }); };
      var kurang = P.syarat || [];
      h += '<div class="cek-box"><div class="cek-judul">Cek kelengkapan naskah & bahan ujian</div><ul class="cek-list">' + wajib.map(function (x) {
        var ok = ada(x.jenis);
        return '<li class="' + (ok ? 'ok' : 'no') + '"><span>' + (ok ? '✔' : '✖') + '</span>' + esc(x.label || x.nama || x.jenis) + (ok ? ' — sudah diunggah' : ' — <b>belum diunggah</b>') + '</li>';
      }).join('') + '</ul>' +
        (kurang.length ? '<div class="alert warn" style="margin:8px 0 0"><b>Belum dapat disetujui:</b><ul>' + kurang.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>' :
          '<label class="cek-item"><input type="checkbox" name="konfirmasi" required> <span>Saya telah memeriksa bahwa <b>naskah tesis dan seluruh bahan ujian sudah lengkap</b> diunggah dan layak diujikan.</span></label>') + '</div>';
    }
    var bisa = !(n === 4 && (P.syarat || []).length);
    h += '<div class="row" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" data-close>Batal</button>' +
      (bisa ? '<button type="submit" class="btn ok" data-busy="Menyimpan…" disabled>✓ Setujui tahap ini</button>' : '') + '</div></form>';
    modal(h, function (d) {
      var data = { tesis_id: t.id, tahap: n, keputusan: 'Disetujui', isi: isi, konfirmasi: true };
      if (n === 2 || n === 3) data.tgl_seminar = d.tgl_seminar;
      return api('keputusan', data).then(function (nd) {
        S.D = nd; renderDetail(nd);
        toast(nd.progres.tahap[n - 1].status === 'SELESAI' ? 'Tahap ' + nama + ' selesai.' : 'Persetujuan tersimpan; menunggu pembimbing lainnya.', 'ok');
      });
    });
    var f = $('#modal form'), b = $('#modal button[type=submit]');
    if (f && b) f.onchange = f.oninput = function () { var c = $('input[name=konfirmasi]', f), tg = $('input[name=tgl_seminar]', f); b.disabled = !(c && c.checked && (!tg || tg.value)); };
  }
  // ---------- tanda tangan elektronik (pejabat) — status per dokumen: D.ttd['SK:<ke>'] / D.ttd['BA:<id ujian>']
  function ttdOf(D, kunci) { return (D && D.ttd && D.ttd[kunci]) || null; }
  function ttdChip(tt) {
    if (!tt) return '';
    var kelola = S.user && (S.user.role === 'admin' || S.user.role === 'pimpinan' || S.user.role === 'pejabat');
    var x = { Menunggu: ['wait', '✍ Menunggu tanda tangan pejabat'], Ditandatangani: ['ok', '✔ Ditandatangani ' + (tt.pejabat || '')],
      Dikembalikan: kelola ? ['bad', '↩ Dikembalikan pejabat'] : ['wait', '✍ Dalam proses perbaikan prodi'] }[tt.status];
    if (!kelola && tt.status === 'Dikembalikan') return '<span class="ttd-chip ttd-wait">' + esc(x[1]) + '</span>';
    if (!x) return '';
    var tip = tt.status === 'Ditandatangani' ? 'Ditandatangani secara elektronik ' + fmt(tt.waktu_ttd) + (tt.jabatan ? ' (' + tt.jabatan + ')' : '') : tt.status === 'Dikembalikan' ? 'Catatan pejabat: ' + tt.catatan : 'Diajukan ' + fmt(tt.diajukan);
    return '<span class="ttd-chip ttd-' + x[0] + '" title="' + esc(tip) + '">' + esc(x[1]) + '</span>';
  }
  function ttdAksiAdmin(tt, jenis, ref, tanpaCatatan) {
    var h = '';
    if (!tt || tt.status === 'Dikembalikan') h += '<button class="btn sm" data-ajukan-ttd="' + jenis + '|' + esc(ref) + '" data-busy="Mengajukan…">✍ ' + (tt ? 'Ajukan ulang' : 'Ajukan tanda tangan') + '</button>';
    if (tt && tt.status !== 'Ditandatangani') h += '<button class="btn sm ghost" data-batal-ttd="' + esc(tt.id) + '" data-busy="Membatalkan…" title="Batalkan pengajuan (mis. dokumen akan ditandatangani basah)">Batalkan pengajuan</button>';
    if (tt && tt.status === 'Dikembalikan' && tt.catatan && !tanpaCatatan) h += '<div class="ttd-cat">Catatan pejabat: ' + esc(tt.catatan) + '</div>';
    return h;
  }
  function chip(st, rev) {
    var l = STATUS[st] || st;
    if (st === 'REVISI' && rev) l = 'Perlu revisi ke-' + rev;
    return '<span class="chip s-' + esc(st) + '">' + esc(l) + '</span>';
  }
  function lamaTxt(du) { return du.bulan + ' bln ' + du.hari + ' hr'; }
  function durasiChip(du) {
    if (!du || du.level === 'kosong') return '<span class="dur dur-kosong" title="Tanggal SK belum diisi">SK belum diisi</span>';
    var pre = du.periode > 1 ? 'SK-' + du.periode + ' · ' : '';
    var t = du.selesai ? 'Selesai ' + lamaTxt(du.total) : du.perluPerpanjangan ? 'SK-' + du.periode + ' habis +' + (-du.sisaHari) + ' hr' : pre + lamaTxt(du);
    var tip = (du.perluPerpanjangan ? 'Perlu perpanjangan SK ke periode ' + (du.periode + 1) + ' · ' : '') + 'Periode SK ke-' + du.periode + ' sejak ' + fmtD(du.tgl_sk) + (du.selesai ? '' : (du.sisaHari >= 0 ? ' · sisa ' + du.sisaHari + ' hari menuju batas ' + S.meta.durasi.ideal + ' bulan' : ' · lewat ' + (-du.sisaHari) + ' hari dari batas'));
    return '<span class="dur dur-' + du.level + '" title="' + esc(tip) + '">⏱ ' + esc(t) + '</span>';
  }
  function levelLabel(l) {
    var m = S.meta.durasi;
    var dua = m.lama && m.lama !== m.ideal, x = function (a, b) { return dua ? a + ' / ' + b : String(a); };
    return { hijau: 'Aman (< ' + x(m.kuning, m.kuningLama) + ' bln)', kuning: 'Waspada (' + x(m.kuning + '–' + m.merah, m.kuningLama + '–' + m.merahLama) + ' bln)',
      merah: 'Mendekati batas (' + x(m.merah + '–' + m.ideal, m.merahLama + '–' + m.lama) + ' bln)', lewat: 'Lewat masa SK — perlu diperpanjang', kosong: 'Tanggal SK belum diisi' }[l];
  }
  /** Keterangan masa berlaku SK: 6 bulan (SK pertama sejak Desember 2026) / 12 bulan (mahasiswa lama). */
  function masaSKTxt() {
    var m = S.meta.durasi;
    return m.lama && m.lama !== m.ideal ? 'Masa berlaku SK per periode: <b>' + m.ideal + ' bulan</b> untuk SK pertama sejak ' + fmtD(m.mulaiBaru) + ', <b>' + m.lama + ' bulan</b> untuk mahasiswa lama. Angka "a / b" pada kategori = masa ' + m.ideal + ' / ' + m.lama + ' bulan.' :
      'Masa berlaku SK per periode: <b>' + m.ideal + ' bulan</b>.';
  }
  function durasiBox(D) {
    var du = D.durasi, m = S.meta.durasi, isAdmin = D.akses === 'admin';
    if (!D.tesis || !D.p1) return '';
    if (!du || du.level === 'kosong') {
      return '<div class="dur-box kosong"><div class="big"><small>Lama proses</small>—</div><div class="txt">Tanggal SK pembimbing belum diisi' + (isAdmin ? ' — isi pada form Data tesis (Tahap 1).' : '; hubungi program studi.') + '</div><div></div></div>';
    }
    var pct = Math.min(100, du.totalHari * 100 / du.idealHari);
    var per = 'Periode SK ke-' + du.periode;
    var ket;
    var masa = du.masa || m.ideal;
    if (du.selesai) ket = 'Tesis selesai dalam <b>' + lamaTxt(du.total) + '</b> sejak SK pertama (' + fmtD(du.tgl_sk1) + '), menggunakan ' + du.periode + ' periode SK' + (du.periode > 1 || du.level === 'lewat' ? ' — melewati masa SK ' + masa + ' bulan.' : ' — sesuai masa SK.');
    else if (du.perluPerpanjangan) ket = '<b>SK periode ke-' + du.periode + ' berakhir ' + fmtD(du.batas) + '</b> (lewat ' + (-du.sisaHari) + ' hari). Masuk periode ke-' + (du.periode + 1) + ': <b>SK pembimbing harus diperbarui.</b>';
    else ket = per + ' sejak ' + fmtD(du.tgl_sk) + ' · <b>sisa ' + du.sisaHari + ' hari</b> menuju batas masa SK ' + masa + ' bulan (' + fmtD(du.batas) + ')' +
      (du.level === 'merah' ? ' — <b>mendekati batas</b>, siapkan perpanjangan bila belum selesai.' : du.level === 'kuning' ? ' — perlu dipercepat.' : '.');
    if (!du.selesai && du.periode > 1) ket += '<br>Total sejak SK pertama (' + fmtD(du.tgl_sk1) + '): <b>' + lamaTxt(du.total) + '</b>.';
    var riw = '';
    var bisaUnduh = isAdmin || D.akses === 'pimpinan';
    var adaSah = (du.riwayat || []).some(function (r) { var tt = ttdOf(D, 'SK:' + r.ke); return tt && tt.status === 'Ditandatangani'; });
    var adaTtd = (du.riwayat || []).some(function (r) { return !!ttdOf(D, 'SK:' + r.ke); });
    if (du.riwayat && (du.riwayat.length > 1 || bisaUnduh || adaTtd)) {
      riw = '<div style="grid-column:1/-1;margin-top:8px;font-size:12.5px"><b>Riwayat SK:</b> ' + du.riwayat.map(function (r) {
        return 'SK ke-' + r.ke + (r.ke > 1 ? ' (perpanjangan)' : '') + ' ' + fmtD(r.tgl_sk) + (r.nomor_sk ? ' (No. ' + esc(r.nomor_sk) + ')' : '') + ' → batas ' + fmtD(r.batas) + (r.sampai ? ', diperbarui ' + fmtD(r.sampai) : '') +
          (r.bayar ? ' <a href="' + esc(r.bayar.url) + '" target="_blank" rel="noopener" class="small">[bukti bayar]</a>' : '');
      }).join(' · ') + ' <span style="opacity:.85">· masa SK ' + (du.masa || m.ideal) + ' bulan</span></div>';
      var kembali = isAdmin ? (du.riwayat || []).map(function (r) { var tt = ttdOf(D, 'SK:' + r.ke); return tt && tt.status === 'Dikembalikan' ? { r: r, tt: tt } : null; }).filter(Boolean) : [];
      kembali.forEach(function (k) {
        riw += '<div class="alert warn ttd-kembali" style="grid-column:1/-1;margin:10px 0 0"><b>↩ ' + esc(k.tt.pejabat || 'Pejabat') + ' mengembalikan SK ' + (k.r.ke > 1 ? 'Perpanjangan ' + (k.r.ke - 1) : 'Pembimbing') +
          ' untuk diperbaiki.</b><div style="margin:4px 0 8px">' + esc(k.tt.catatan) + '</div>' +
          '<button class="btn sm primary" data-perbaiki-sk="1">✎ Perbaiki penetapan pembimbing/penguji</button> <span class="small muted">Setelah data disimpan, SK otomatis diajukan ulang ke pejabat.</span></div>';
      });
      riw += bayarBox(D, du, isAdmin);
      if (bisaUnduh || adaTtd) riw += '<div class="sk-aksi" style="grid-column:1/-1">' + du.riwayat.map(function (r) {
          var tt = ttdOf(D, 'SK:' + r.ke), sah = tt && tt.status === 'Ditandatangani', nm = 'SK ' + (r.ke > 1 ? 'Perpanjangan ' + (r.ke - 1) : 'Pembimbing');
          if (!bisaUnduh && !tt) return '';
          return '<div class="sk-row">' + (bisaUnduh || sah ? '<button class="btn sm' + (r.ke === du.periode ? ' primary' : '') + '" data-unduh-sk="' + r.ke + '" data-busy="Menyiapkan PDF…">⬇ Unduh ' + nm + ' (PDF)</button>' : '<span class="small">' + nm + ':</span>') +
            ttdChip(tt) + (isAdmin ? ttdAksiAdmin(tt, 'SK', r.ke, true) : '') + '</div>';
        }).join('') + (isAdmin && !du.selesai ? '<div class="sk-row"><button class="btn sm' + (du.bayarBerikut && du.bayarBerikut.berkas ? (du.perluPerpanjangan ? ' warn' : '') : ' ghost') + '" data-perpanjang="1"' +
          (du.bayarBerikut && du.bayarBerikut.berkas ? '' : ' title="Perlu bukti pembayaran perpanjangan terlebih dahulu"') + '>＋ Perbarui SK (periode ke-' + (du.periode + 1) + ')</button></div>' : '') + '</div>';
    }
    return '<div class="dur-box ' + du.level + '"><div class="big"><small>' + (du.selesai ? 'Total lama' : per) + '</small>' + lamaTxt(du.selesai ? du.total : du) + '</div>' +
      '<div class="txt">' + ket + '</div><div class="tbar"><i style="width:' + pct + '%"></i></div>' + riw + '</div>';
  }
  function namaDosen(D, b, usul) { return b ? esc(b.nama) : (usul ? '<span class="faint">usulan: ' + esc(usul.nama) + '</span>' : '—'); }
  function jalurChip(j) { return j ? '<span class="chip nodot j-' + esc(j) + '">Jalur ' + esc(j) + '</span>' : '<span class="chip nodot s-BELUM">Jalur belum dipilih</span>'; }
  function stageName(n) { var t = S.meta && S.meta.tahap[n - 1]; return t ? t.nama : (n > 5 ? 'Selesai' : '-'); }
  function opt(list, val, ph) {
    return (ph !== undefined ? '<option value="">' + esc(ph) + '</option>' : '') + list.map(function (x) {
      var v = typeof x === 'object' ? x.v : x, l = typeof x === 'object' ? x.l : x;
      return '<option value="' + esc(v) + '"' + (String(v) === String(val || '') ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
  }

  function toast(msg, type) {
    var t = $('#toast');
    t.textContent = msg; t.className = 'toast show ' + (type || '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = 'toast'; }, type === 'err' ? 6000 : 3200);
  }

  function busy(btn, fn) {
    if (btn && btn.disabled) return Promise.resolve();
    var html = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> ' + (btn.dataset.busy || 'Memproses…'); }
    return Promise.resolve().then(fn).catch(function (e) { toast(e.message || String(e), 'err'); })
      .then(function (v) { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = html; } return v; });
  }

  // ------------------------------------------------------------ API
  function api(action, data) {
    if (!CFG.API_URL || CFG.API_URL.indexOf('GANTI_DENGAN') >= 0)
      return Promise.reject(new Error('API_URL belum diatur. Buka config.js dan isi dengan URL Web App Apps Script.'));
    return fetch(CFG.API_URL, {
      method: 'POST',
      // tanpa header khusus → "simple request", tidak memicu preflight CORS
      body: JSON.stringify({ action: action, data: data || {}, token: S.token })
    }).catch(function () {
      throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet atau URL API.');
    }).then(function (res) {
      return res.json().catch(function () {
        throw new Error('Respons server tidak valid. Pastikan Web App di-deploy dengan akses "Siapa saja".');
      });
    }).then(function (j) {
      if (!j.ok) {
        if (j.code === 'AUTH' && action !== 'login') { clearSession(); setTimeout(function () { go('#/login'); }, 0); }
        throw new Error(j.error || 'Terjadi kesalahan.');
      }
      return j.data;
    });
  }

  function saveSession(token, user) {
    S.token = token; S.user = user;
    localStorage.setItem('simtesis_token', token);
    localStorage.setItem('simtesis_user', JSON.stringify(user));
  }
  function clearSession() {
    S.token = ''; S.user = null; S.D = null; S.openFor = null;
    localStorage.removeItem('simtesis_token'); localStorage.removeItem('simtesis_user');
  }

  // ------------------------------------------------------------ router
  var ROUTES = [
    { re: /^#\/login$/, view: viewLogin, pub: true },
    { re: /^#\/daftar$/, view: viewRegister, pub: true },
    { re: /^(#\/?)?$/, view: viewHome },
    { re: /^#\/tesis\/([\w-]+)$/, view: viewTesis },
    { re: /^#\/pengguna(?:\/(verifikasi|tanpa-email))?$/, view: viewUsers, role: 'admin' },
    { re: /^#\/sk$/, view: viewSK, role: ['admin', 'pimpinan', 'pejabat'] },
    { re: /^#\/ttd$/, view: viewTTD, role: ['admin', 'pejabat'] },
    { re: /^#\/unduh\/(SK|BA)\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/, view: viewUnduh },
    { re: /^#\/ringkasan$/, view: function () { return viewAdmin(); }, role: ['pejabat'] },
    { re: /^#\/verifikasi\/([0-9A-Za-z]{1,40})$/, view: viewVerifikasi, bebas: true },
    { re: /^#\/akun$/, view: viewAkun }
  ];

  // ------------------------------------------------------------ panduan & template (selalu tampil di atas halaman utama)
  var LINK_PANDUAN = CFG.PANDUAN_URL || 'https://drive.google.com/drive/folders/1LgPyVU7Il4zWMnNcb9m9lTh0G4YJceqW?usp=drive_link';
  var LINK_PANDUAN_SIM = CFG.PANDUAN_SIMTESIS_URL || 'panduan.html'; // panduan penggunaan SIMTESIS (file panduan.html di repo)
  var RUTE_PANDUAN = [viewLogin, viewRegister, viewHome, viewAkun];
  function kartuPanduan(url, ikon, judul, ket, tombol) {
    return '<a class="panduan" href="' + esc(url) + '" target="_blank" rel="noopener">' +
      '<span class="pd-ic" aria-hidden="true"><svg viewBox="0 0 24 24">' + ikon + '</svg></span>' +
      '<span class="pd-tx"><b>' + judul + '</b><small>' + ket + '</small></span>' +
      '<span class="pd-go">' + tombol + ' <span aria-hidden="true">↗</span></span></a>';
  }
  function renderPanduan(r) {
    var el = $('#panduan');
    if (!el) { el = document.createElement('div'); el.id = 'panduan'; app.parentNode.insertBefore(el, app); }
    var tampil = (!!LINK_PANDUAN || !!LINK_PANDUAN_SIM) && RUTE_PANDUAN.indexOf(r.view) >= 0;
    el.hidden = !tampil;
    if (!tampil) return;
    var g = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"';
    var k = [];
    if (LINK_PANDUAN_SIM) k.push(kartuPanduan(LINK_PANDUAN_SIM,
      '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z" ' + g + '/>',
      'Panduan Penggunaan SIMTESIS', 'Cara membuat akun, mengunggah berkas, bimbingan, sampai ujian, lengkap dengan contoh tampilan.', 'Baca panduan'));
    if (LINK_PANDUAN) k.push(kartuPanduan(LINK_PANDUAN,
      '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" ' + g + '/>',
      'Panduan &amp; Template Tesis', 'Panduan penulisan dan template dokumen setiap tahap, untuk mahasiswa dan dosen.', 'Buka folder'));
    el.innerHTML = '<div class="panduan-grid' + (k.length > 1 ? ' dua' : '') + '">' + k.join('') + '</div>';
  }

  function router() {
    var h = location.hash || '#/';
    var r = null, m = null;
    for (var i = 0; i < ROUTES.length; i++) { m = h.match(ROUTES[i].re); if (m) { r = ROUTES[i]; break; } }
    if (!r) { go('#/'); return; }
    if (!r.pub && !r.bebas && !S.token) {
      if (h !== '#/' && h !== '#' && h !== '') sessionStorage.setItem('simtesis_next', h); // kembali ke tautan tujuan setelah login
      go('#/login'); return;
    }
    if (r.pub && S.token) { go('#/'); return; }
    if (r.role && S.user && [].concat(r.role).indexOf(S.user.role) < 0) { go('#/'); return; }
    app.onclick = null; app.onchange = null; app.onsubmit = null; app.oninput = null;
    renderTopbar(h);
    renderPanduan(r);
    app.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';
    window.scrollTo(0, 0);
    loadMeta().then(function () { return r.view.apply(null, m.slice(1)); }).catch(function (e) {
      app.innerHTML = '<div class="card pad" style="max-width:640px;margin:40px auto"><h3>Gagal memuat</h3><p class="muted">' + esc(e.message) +
        '</p><button class="btn primary" onclick="location.reload()">Muat ulang</button></div>';
    });
  }

  var VERSI_BACKEND_MIN = '1.19.0';
  // versi aset (dari ?v= pada app.js di index.html) — dipakai saat memuat pustaka PDF SK
  var VERSI_ASET = (function () { var sc = document.querySelector('script[src*="app.js"]'); var m = sc && /[?&]v=([^&]+)/.exec(sc.src); return m ? m[1] : String(Date.now()); })();
  function normMeta(m) {
    m.durasi = m.durasi || { ideal: 6, kuning: 4, merah: 5 };
    m.versi = m.versi || '1.0.0';
    return m;
  }
  function backendLama() {
    var a = String(S.meta.versi).split('.').map(Number), b = VERSI_BACKEND_MIN.split('.').map(Number);
    for (var i = 0; i < 3; i++) { if ((a[i] || 0) !== b[i]) return (a[i] || 0) < b[i]; }
    return false;
  }
  function peringatanBackend() {
    if (!S.meta || !backendLama() || !S.user || S.user.role !== 'admin') return '';
    return '<div class="alert warn" style="margin-bottom:16px"><b>Server (Apps Script) masih versi ' + esc(S.meta.versi) + '</b>, website memerlukan versi ' + VERSI_BACKEND_MIN +
      ' atau lebih baru, sehingga sebagian fitur (lama proses, SK pembimbing) belum berfungsi.<ol style="margin:6px 0 0;padding-left:20px">' +
      '<li>Di editor Apps Script pastikan Code.gs berisi <code>VERSI: \'' + VERSI_BACKEND_MIN + '\'</code> dan sudah disimpan.</li>' +
      '<li><b>Deploy → Kelola deployment</b> → pilih deployment yang URL-nya berakhiran <code>…' + esc(String(CFG.API_URL || '').replace(/\/exec$/, '').slice(-8)) + '/exec</code> → ✏️ Edit → <b>Versi: Versi baru</b> → Deploy.</li>' +
      '<li>Jika Anda terlanjur membuat <i>Deployment baru</i> (URL berbeda), salin URL /exec yang baru ke <code>config.js</code> di GitHub.</li></ol></div>';
  }
  function normRows(L) { (L || []).forEach(function (r) { if (!r.durasi) r.durasi = { level: 'kosong' }; }); return L; }
  function loadMeta() {
    if (S.meta) return Promise.resolve(S.meta);
    var cached = safeJSON(sessionStorage.getItem('simtesis_meta'));
    var simpan = function (m) { S.meta = normMeta(m); sessionStorage.setItem('simtesis_meta', JSON.stringify(m)); return S.meta; };
    // meta selalu diambil ulang agar versi server terbaru langsung terbaca; cache hanya cadangan bila gagal
    return api('meta').then(simpan).catch(function (e) { if (cached) { S.meta = normMeta(cached); return S.meta; } throw e; });
  }

  function renderTopbar(h) {
    var bar = $('#topbar');
    if (!S.token || !S.user) { bar.hidden = true; return; }
    bar.hidden = false;
    var items = {
      mahasiswa: [['#/', 'Progres Tesis'], ['#/akun', 'Akun']],
      dosen: [['#/', 'Mahasiswa Bimbingan'], ['#/akun', 'Akun']],
      admin: [['#/', 'Ringkasan'], ['#/sk', 'SK Pembimbing'], ['#/ttd', 'Tanda Tangan'], ['#/pengguna', 'Pengguna'], ['#/akun', 'Akun']],
      pejabat: [['#/', 'Tanda Tangan'], ['#/ringkasan', 'Ringkasan'], ['#/sk', 'SK Pembimbing'], ['#/akun', 'Akun']],
      pimpinan: [['#/', 'Ringkasan'], ['#/sk', 'SK Pembimbing'], ['#/akun', 'Akun']]
    }[S.user.role] || [];
    $('#nav').innerHTML = items.map(function (x) {
      var keTesis = h.indexOf('#/tesis') === 0, utamaTesis = S.user.role === 'pejabat' ? '#/ringkasan' : '#/';
      var on = (x[0] === '#/' && (h === '#/' || h === '')) || (keTesis && x[0] === utamaTesis) || (x[0] !== '#/' && h.indexOf(x[0]) === 0);
      return '<a href="' + x[0] + '" class="' + (on ? 'on' : '') + '">' + x[1] + '</a>';
    }).join('')
    if (LINK_PANDUAN_SIM) $('#nav').innerHTML += '<a href="' + esc(LINK_PANDUAN_SIM) + '" target="_blank" rel="noopener" class="nav-panduan" title="Panduan penggunaan SIMTESIS">Panduan <span aria-hidden="true">↗</span></a>';
    $('#who').innerHTML = '<div class="name"><b>' + esc(S.user.nama) + '</b><small>' + esc(S.user.role === 'admin' ? 'Admin Prodi' : S.user.role === 'pimpinan' ? 'Pemantauan' : S.user.role === 'pejabat' ? (S.user.jabatan || 'Pejabat') : S.user.role) + ' · ' + esc(S.user.username) + '</small></div>' +
      '<button id="btnLogout">Keluar</button>';
    $('#btnLogout').onclick = function () { api('logout').catch(function () {}); clearSession(); go('#/login'); };
  }

  // ------------------------------------------------------------ auth views
  function authShell(inner) {
    return '<div class="auth-wrap"><div class="auth-hero">' +
      '<span class="eyebrow">MAGISTER TEKNIK SIPIL · FT UNIVERSITAS JANABADRA</span>' +
      '<h1>Pantau progres tesis, <span>dari judul sampai publikasi.</span></h1>' +
      '<p>Mahasiswa mengunggah berkas setiap tahap, dosen pembimbing memberi saran dan persetujuan, prodi melihat keseluruhan progres dalam satu dasbor.</p>' +
      '<div class="flow"><div>Seminar Judul</div><div>Proposal</div><div>Seminar Hasil</div><div>Naskah Tesis</div><div>Luaran Akhir</div></div>' +
      '</div><div class="card auth-card">' + inner + '</div></div>';
  }

  function viewLogin() {
    app.innerHTML = authShell(
      '<h2>Masuk</h2><p class="sub">Gunakan NIM (mahasiswa), username/NIDN (dosen), atau email.</p>' +
      '<form id="fLogin"><div class="field"><label class="f" for="lu">NIM / Username / Email</label><input type="text" id="lu" autocomplete="username" required></div>' +
      '<div class="field"><label class="f" for="lp">Password</label><input type="password" id="lp" autocomplete="current-password" required></div>' +
      '<button class="btn primary block" type="submit" data-busy="Masuk…">Masuk</button></form>' +
      '<p class="small muted" style="margin-top:18px">Mahasiswa baru? <a href="#/daftar"><b>Daftar akun</b></a><br>Akun dosen dibuatkan oleh admin prodi. Lupa password? Hubungi admin prodi untuk reset.' +
      (LINK_PANDUAN_SIM ? '<br>Baru memakai SIMTESIS? Baca <a href="' + esc(LINK_PANDUAN_SIM) + '" target="_blank" rel="noopener"><b>panduan penggunaan</b></a>.' : '') + '</p>');
    $('#lu').focus();
    $('#fLogin').onsubmit = function (e) {
      e.preventDefault();
      busy(e.submitter || $('#fLogin button'), function () {
        return api('login', { username: $('#lu').value, password: $('#lp').value }).then(function (r) {
          saveSession(r.token, r.user); toast('Selamat datang, ' + r.user.nama, 'ok');
          var next = sessionStorage.getItem('simtesis_next'); sessionStorage.removeItem('simtesis_next');
          go(next || '#/');
        });
      });
    };
  }

  function viewRegister() {
    var M = S.meta;
    app.innerHTML = authShell(
      '<h2>Daftar akun mahasiswa</h2><p class="sub">Data ini dipakai dosen pembimbing dan prodi untuk mengenali Anda.</p>' +
      '<form id="fReg"><div class="grid2"><div class="field"><label class="f">NIM</label><input type="text" name="username" required></div>' +
      '<div class="field"><label class="f">Angkatan</label><input type="text" name="angkatan" placeholder="2025"></div></div>' +
      '<div class="field"><label class="f">Nama lengkap</label><input type="text" name="nama" required></div>' +
      '<div class="grid2"><div class="field"><label class="f">Email</label><input type="email" name="email" required></div>' +
      '<div class="field"><label class="f">No. HP/WA</label><input type="text" name="hp"></div></div>' +
      '<div class="field"><label class="f">Konsentrasi</label><select name="konsentrasi">' + opt(M.konsentrasi, '', '— pilih —') + '</select></div>' +
      '<div class="grid2"><div class="field"><label class="f">Password</label><input type="password" name="password" minlength="8" required autocomplete="new-password"></div>' +
      '<div class="field"><label class="f">Ulangi password</label><input type="password" name="password2" minlength="8" required autocomplete="new-password"></div></div>' +
      '<button class="btn primary block" type="submit" data-busy="Mendaftar…">Daftar</button></form>' +
      '<p class="small muted" style="margin-top:16px">Sudah punya akun? <a href="#/login"><b>Masuk</b></a></p>');
    $('#fReg').onsubmit = function (e) {
      e.preventDefault();
      var d = formData(e.target);
      if (d.password !== d.password2) { toast('Password tidak sama.', 'err'); return; }
      busy($('#fReg button[type=submit]'), function () {
        return api('register', d).then(function (r) {
          if (r.perluVerifikasi) {
            app.innerHTML = authShell('<h2>Pendaftaran terkirim</h2><div class="alert ok" style="margin:14px 0"><b>Terima kasih, ' + esc(d.nama) + '.</b> Akun dengan NIM <b>' + esc(d.username) +
              '</b> sedang menunggu <b>verifikasi admin program studi</b>.</div><p class="small muted">Anda akan menerima email di <b>' + esc(d.email) +
              '</b> setelah akun diaktifkan. Setelah itu, login dengan NIM dan password yang baru Anda buat.</p><a class="btn primary block" href="#/login">Kembali ke halaman masuk</a>');
            return;
          }
          return api('login', { username: d.username, password: d.password }).then(function (x) {
            saveSession(x.token, x.user); toast('Akun dibuat. Silakan isi data tesis Anda.', 'ok'); go('#/');
          });
        });
      });
    };
  }

  function formData(form) {
    var o = {};
    $$('input,select,textarea', form).forEach(function (el) {
      if (!el.name) return;
      if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; else if (!(el.name in o)) o[el.name] = ''; return; }
      o[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    });
    return o;
  }

  // ------------------------------------------------------------ home
  function viewHome() {
    if (S.user.role === 'mahasiswa') return api('tesisSaya').then(function (D) { renderDetail(D); });
    if (S.user.role === 'dosen') return viewDosen();
    if (S.user.role === 'pejabat') return viewTTD();
    return viewAdmin();
  }

  function viewTesis(id) {
    if (S.user.role === 'mahasiswa') { go('#/'); return; }
    return api('detailTesis', { id: id }).then(function (D) { renderDetail(D); });
  }

  // ------------------------------------------------------------ detail tesis (semua peran)
  // berkas yang pernah diunggah tetapi jenisnya tidak lagi diminta (mis. Lembar Pengesahan, atau berkas jalur lain) — tetap terlihat
  var LABEL_LAMA = { PENGESAHAN: 'Lembar Pengesahan' };
  function berkasLain(D, n, jalur) {
    var aktif = docsFor(n, jalur).map(function (d) { return d.jenis; }), semua = {};
    var tt = S.meta.tahap[n - 1];
    [].concat(tt.docs || [], tt.docsReguler || [], tt.docsPublikasi || []).forEach(function (d) { semua[d.jenis] = d.label; });
    var jenis = [];
    D.berkas.forEach(function (b) { if (b.tahap === n && aktif.indexOf(b.jenis) < 0 && jenis.indexOf(b.jenis) < 0) jenis.push(b.jenis); });
    if (!jenis.length) return '';
    return '<div class="sub-h">Berkas lain yang pernah diunggah</div><div class="docs">' + jenis.map(function (j) {
      return docRow(D, n, { jenis: j, label: semua[j] || LABEL_LAMA[j] || j, wajib: false }, false);
    }).join('') + '</div>';
  }
  function docsFor(n, jalur) {
    var t = S.meta.tahap[n - 1];
    if (t.docs) return t.docs;
    return jalur === 'Publikasi' ? t.docsPublikasi : t.docsReguler;
  }

  function renderDetail(D) {
    S.D = D;
    if (!D.durasi) D.durasi = { level: 'kosong' };
    (D.progres.tahap || []).forEach(function (p) { p.revisiKe = p.revisiKe || 0; });
    var key = (D.tesis && D.tesis.id) || 'baru';
    var aktif = D.progres.aktif;
    if (S.openFor !== key) { S.openFor = key; S.open = new Set([Math.min(aktif, 5)]); }
    var M = S.meta, t = D.tesis, mhs = D.mahasiswa;
    var isM = D.akses === 'mahasiswa';
    var html = '';

    if (!isM) {
      html += '<div class="page-head"><div><a href="#/" class="small">← Kembali ke daftar</a></div>' +
        '<div class="small muted">Anda melihat sebagai <b>' + esc(PERAN[D.akses] || D.akses) + '</b></div></div>';
    }

    html += '<section class="card thesis-head">' +
      '<div class="kicker">' + esc(mhs.nama) + ' · NIM ' + esc(mhs.username) + (mhs.konsentrasi ? ' · ' + esc(mhs.konsentrasi) : '') + (mhs.angkatan ? ' · Angkatan ' + esc(mhs.angkatan) : '') + '</div>' +
      '<h1>' + (t && t.judul ? esc(t.judul) : '<span class="faint">Judul tesis belum diisi</span>') + '</h1>' +
      '<div class="meta-line">' + jalurChip(t && t.jalur) +
      '<span>Pembimbing 1: <b>' + namaDosen(D, D.p1, D.usul1) + '</b></span>' +
      '<span>Pembimbing 2: <b>' + namaDosen(D, D.p2, D.usul2) + '</b></span>' +
      (t && !D.p1 ? '<span class="chip s-MENUNGGU">Pembimbing menunggu penetapan prodi</span>' : '') +
      (mhs.email && !isM ? '<span>Kontak: <a href="mailto:' + esc(mhs.email) + '">' + esc(mhs.email) + '</a>' + (mhs.hp ? ' · ' + esc(mhs.hp) : '') + '</span>' : '') +
      '</div>' +
      durasiBox(D) + '<div class="prog-big"><span class="small muted" style="font-weight:700">Progres</span><div class="bar-track"><div class="bar-fill" style="width:' + D.progres.persen + '%"></div></div><b>' + D.progres.persen + '%</b></div>' +
      '<div class="stepper">' + M.tahap.map(function (s, i) {
        var st = D.progres.tahap[i].status;
        var cls = st === 'SELESAI' ? 'done' : st === 'DILEWATI' ? 'skip' + (aktif > i + 1 ? ' passed' : '') : (i + 1 === aktif ? 'cur ' + st : 'lock');
        return '<button class="step ' + cls + '" data-step="' + s.no + '"><div class="n">' + (st === 'SELESAI' ? '✓' : st === 'DILEWATI' ? '–' : s.no) + '</div><div class="nm">' + esc(s.nama) + '</div><div class="mk">' +
          (st === 'DILEWATI' ? 'Tidak diperlukan' : esc(s.mk)) + '</div></button>';
      }).join('') + '</div></section>';

    if (D.progres.ba) html += '<div class="alert ok" style="margin-top:16px"><b>Tesis telah selesai.</b> SK Berita Acara' + (D.progres.ba.no ? ' No. ' + esc(D.progres.ba.no) : '') + ' tanggal ' + fmtD(D.progres.ba.tgl) + '; seluruh tahapan dinyatakan selesai.</div>';
    else if (D.progres.selesai) html += '<div class="alert ok" style="margin-top:16px"><b>Seluruh tahapan tesis telah disetujui.</b> Luaran akhir sudah lengkap.</div>';
    else if (isM && !t) html += '<div class="alert info" style="margin-top:16px"><b>Langkah pertama:</b> isi judul tesis, pilih jalur, dan usulkan dosen pembimbing 1 & 2 pada Tahap 1 di bawah, lalu unggah bahan seminar judul. Program studi akan memberi saran/revisi dan menetapkan dosen pembimbing.</div>';

    html += '<div class="section-title">Tahapan tesis</div>';
    for (var n = 1; n <= 5; n++) html += stagePanel(D, n);
    html += rekapSaran(D);

    app.innerHTML = html;
    bindDetail();
  }

  function rekapSaran(D) {
    var list = D.catatan.filter(function (c) { return c.peran !== 'mahasiswa' && !/^\[Pembaruan\]/.test(c.isi) && (c.isi || c.keputusan); }).slice().reverse();
    if (!list.length) return '';
    var f = S.rekapF || '';
    var shown = list.filter(function (c) { return !f || c.peran === f; });
    var cnt = function (r) { return list.filter(function (c) { return c.peran === r; }).length; };
    var btn = function (v, l) { return '<button class="btn sm' + (f === v ? ' on' : '') + '" data-rekap="' + v + '">' + l + '</button>'; };
    return '<div class="section-title">Rekap saran pembimbing & program studi</div><section class="card pad">' +
      '<p class="small muted mt0" style="margin-bottom:10px">Semua saran dari seluruh tahap, terbaru di atas. Pembimbing 1, Pembimbing 2, dan program studi saling dapat melihat.</p>' +
      '<div class="rekap-f">' + btn('', 'Semua (' + list.length + ')') + btn('pembimbing1', 'Pembimbing 1 (' + cnt('pembimbing1') + ')') +
      btn('pembimbing2', 'Pembimbing 2 (' + cnt('pembimbing2') + ')') + btn('admin', 'Program studi (' + cnt('admin') + ')') + '</div>' +
      (shown.length ? '<div class="thread">' + shown.map(function (c) {
        return noteHtml(c).replace('<div class="mh">', '<div class="mh"><span class="tag-tahap">' + c.tahap + '. ' + esc(stageName(c.tahap)) + '</span>');
      }).join('') + '</div>' : '<div class="small faint">Belum ada saran dari pihak ini.</div>') + '</section>';
  }

  function perpanjangModal(D) {
    perpanjangModalX(D.mahasiswa.nama, D.durasi, D.tesis.id, function (nd) { renderDetail(nd); });
  }
  function perpanjangModalX(namaMhs, du, tesisId, selesai) {
    var D = { mahasiswa: { nama: namaMhs }, tesis: { id: tesisId } };
    var today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    var byr = du.bayarBerikut && du.bayarBerikut.berkas;
    if (!byr) {
      modal('<h3>Perbarui SK pembimbing — periode ke-' + (du.periode + 1) + '</h3><div class="alert warn">Bukti pembayaran perpanjangan SK periode ke-' + (du.periode + 1) +
        ' untuk <b>' + esc(namaMhs) + '</b> belum diunggah. SK hanya dapat diperbarui setelah ada bukti pembayaran baru.</div>' +
        '<div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn" data-close>Tutup</button><button type="button" class="btn primary" id="btnByrDlm">⬆ Unggah atas nama mahasiswa</button></div>');
      $('#btnByrDlm').onclick = function () { modalBayarSK(tesisId, du.periode + 1, namaMhs, selesai); };
      return;
    }
    modal('<h3>Perbarui SK pembimbing — periode ke-' + (du.periode + 1) + '</h3>' +
      '<div class="alert ok" style="margin-bottom:10px">✔ Bukti pembayaran: <a href="' + esc(byr.url) + '" target="_blank" rel="noopener">' + esc(byr.nama) + '</a> (' + fmt(byr.waktu) + ')</div>' +
      '<p class="small muted">' + esc(D.mahasiswa.nama) + ' · SK periode ke-' + du.periode + ' (' + fmtD(du.tgl_sk) + ') berakhir ' + fmtD(du.batas) +
      '. Masa berlaku SK baru <b>' + (du.masa || S.meta.durasi.ideal) + ' bulan</b>. Riwayat SK sebelumnya tetap tersimpan.</p><form>' +
      '<div class="grid2"><div class="field"><label class="f">Tanggal SK baru</label><input type="date" name="tgl_sk" value="' + today + '" required></div>' +
      '<div class="field"><label class="f">Nomor SK</label><input type="text" name="nomor_sk" placeholder="kosongkan = nomor otomatis"><div class="hint">Kosongkan agar diberi nomor urut otomatis.</div></div></div>' +
      '<div class="field"><label class="f">Keterangan (opsional)</label><input type="text" name="keterangan" placeholder="mis. perpanjangan semester genap 2026/2027"></div>' +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Menyimpan…">Simpan SK baru</button></div></form>',
      function (d) {
        d.tesis_id = D.tesis.id;
        return api('perpanjangSK', d).then(function (nd) {
          selesai(nd); toast('SK periode ke-' + (du.periode + 1) + ' disimpan. Pembimbing & mahasiswa diberi notifikasi.', 'ok');
          setTimeout(function () { modalSKSiap(nd, du.periode + 1); }, 50);
        });
      });
  }

  function decisionBox(label, dec) {
    return '<div class="appr"><span class="who-l">' + esc(label) + '</span>' +
      (dec ? '<span class="chip k-' + esc(dec.keputusan) + '">' + esc(dec.keputusan) + '</span><small>' + fmt(dec.waktu) + '</small>'
        : '<span class="chip s-BELUM">Belum ada keputusan</span>') + '</div>';
  }

  function stagePanel(D, n) {
    var M = S.meta, s = M.tahap[n - 1], P = D.progres.tahap[n - 1], t = D.tesis;
    var aktif = D.progres.aktif, st = P.status, open = S.open.has(n);
    var isM = D.akses === 'mahasiswa', isAdmin = D.akses === 'admin';
    var isDosen = D.akses === 'pembimbing1' || D.akses === 'pembimbing2';
    var unlocked = n <= aktif;

    var h = '<section class="card stage ' + st + (open ? ' open' : '') + '" id="stage-' + n + '">' +
      '<div class="stage-h" data-toggle="' + n + '"><div class="num">' + (st === 'SELESAI' ? '✓' : st === 'DILEWATI' ? '–' : n) + '</div>' +
      '<div class="grow"><h3>' + esc(s.nama) + '</h3><div class="mk">' + esc(s.mk) + (n === 1 ? ' · diputuskan program studi' : '') + (P.revisiKe ? ' · ' + P.revisiKe + '× revisi' : '') + (P.tglSelesai ? ' · disetujui ' + fmtD(P.tglSelesai) : '') + '</div></div>' +
      chip(st, P.revisiKe) + '<span class="caret">▾</span></div><div class="stage-b">';

    h += '<p class="desc">' + esc(s.ket) + '</p>';
    var tglSem = t && (n === 2 ? t.tgl_sempro : n === 3 ? t.tgl_semhas : '');
    if (tglSem) h += '<div class="sem-tgl">📅 ' + (n === 2 ? 'Seminar proposal' : 'Seminar hasil') + ' dilaksanakan <b>' + fmtD(tglSem) + '</b></div>';

    if (st === 'DILEWATI') {
      var nLanjut = n + 1 <= M.tahap.length ? M.tahap[n].nama : 'tahap berikutnya';
      h += '<div class="alert info"><b>Tidak diperlukan pada jalur ' + esc(t && t.jalur) + '.</b> Mahasiswa jalur ' + esc(t && t.jalur) + ' tidak melaksanakan ' + esc(s.nama.toLowerCase()) +
        '; setelah ' + esc(M.tahap[n - 2].nama) + ' disetujui pembimbing, langsung lanjut ke <b>' + esc(nLanjut) + '</b>.</div>';
      var lama = docsFor(n, '').filter(function (d) { return D.berkas.some(function (b) { return b.tahap === n && b.jenis === d.jenis; }); });
      if (lama.length) h += '<div class="sub-h">Berkas yang pernah diunggah</div><div class="docs">' + lama.map(function (d) { return docRow(D, n, d, false); }).join('') + '</div>';
      return h + '</div></section>';
    }

    if (n === 5 && t) h += ujianBox(D, isAdmin) + ((D.ujian || []).length ? '' : baBox(D, isAdmin));
    if (!unlocked) {
      h += '<div class="alert info">Tahap ini terbuka setelah tahap sebelumnya disetujui' + (n === 2 ? ' program studi.' : ' pembimbing.') + '</div>';
      if (n === 5) h += publikasiSection(D);
      return h + '</div></section>';
    }

    var siapa = n === 1 ? 'Program studi' : 'Pembimbing';
    var revTxt = '<b>' + siapa + ' meminta revisi' + (P.revisiKe ? ' ke-' + P.revisiKe : '') + '.</b> ';
    // admin menetapkan pembimbing sendiri pada seminar judul → butir "usulan pembimbing" tidak relevan baginya
    var syaratTampil = n === 1 && isAdmin ? P.syarat.filter(function (x) { return !/Usulan dosen pembimbing/.test(x); }) : P.syarat;
    if (n === aktif && syaratTampil.length && t) {
      h += '<div class="alert ' + (st === 'REVISI' ? 'warn' : 'info') + '" style="margin-bottom:14px">' +
        (st === 'REVISI' ? revTxt + 'Unggah versi perbaikan, lalu ' + siapa.toLowerCase() + ' akan meninjau kembali.' : '<b>Yang perlu dilengkapi sebelum tahap ini dapat disetujui:</b>') +
        '<ul>' + syaratTampil.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>';
    } else if (st === 'REVISI') {
      h += '<div class="alert warn" style="margin-bottom:14px">' + revTxt + 'Baca saran di bawah, unggah versi perbaikan, lalu ' + siapa.toLowerCase() + ' akan meninjau kembali.</div>';
    } else if (st === 'MENUNGGU') {
      h += '<div class="alert info" style="margin-bottom:14px">Berkas sudah lengkap. <b>' + (n === 1 ? 'Menunggu keputusan program studi (seminar judul & penetapan pembimbing).' : 'Menunggu persetujuan dosen pembimbing.') + '</b>' +
        (P.revisiKe ? ' Perbaikan revisi ke-' + P.revisiKe + ' sudah diunggah.' : '') + '</div>';
    }
    if (n === 1 && isDosen) {
      h += '<div class="alert info" style="margin-bottom:14px">Seminar judul ditangani program studi. Saran/revisi prodi di bawah menjadi acuan bimbingan Anda.</div>';
    }

    if (t) {
      h += '<div class="approvals">' + (n === 1 ? decisionBox('Program Studi', P.admin) :
        decisionBox('Pembimbing 1' + (D.p1 ? ' · ' + D.p1.nama : ''), P.p1) +
        decisionBox('Pembimbing 2' + (D.p2 ? ' · ' + D.p2.nama : ''), P.p2) +
        (P.admin ? decisionBox('Prodi', P.admin) : '')) + '</div>';
    }

    if (n === 1 && (isM || isAdmin)) h += tesisForm(D);
    if (n === 5) h += publikasiSection(D);

    // berkas wajib mahasiswa
    if (n === 5 && !(t && t.jalur)) {
      h += '<div class="alert warn">Pilih jalur tesis terlebih dahulu (Tahap 1) untuk melihat berkas luaran yang diperlukan.</div>';
    } else {
      h += '<div class="sub-h">Berkas tahap ini</div><div class="docs">' +
        docsFor(n, t && t.jalur).map(function (d) { return docRow(D, n, d, isM && !!t); }).join('') + '</div>' + berkasLain(D, n, t && t.jalur);
    }

    // berkas koreksi dosen
    var kor = D.berkas.filter(function (b) { return b.tahap === n && b.jenis === 'KOREKSI'; });
    if (kor.length || (isDosen && n > 1) || isAdmin) {
      h += '<div class="sub-h">Berkas koreksi dari ' + (n === 1 ? 'program studi' : 'pembimbing') + '</div><div class="docs">' +
        docRow(D, n, { jenis: 'KOREKSI', label: 'Naskah dengan catatan/coretan ' + (n === 1 ? 'prodi' : 'pembimbing'), wajib: false }, (isDosen && n > 1) || isAdmin) + '</div>';
    }

    // thread saran
    var notes = D.catatan.filter(function (c) { return c.tahap === n; });
    h += '<div class="sub-h">' + (n === 1 ? 'Saran program studi' : 'Saran & diskusi bimbingan') + ' <span class="faint small">(' + notes.length + ')</span></div>';
    h += notes.length ? '<div class="thread">' + notes.map(noteHtml).join('') + '</div>' : '<div class="small faint">' + (n === 1 ? 'Belum ada saran dari program studi.' : 'Belum ada catatan pada tahap ini.') + '</div>';

    if (t) {
      if (isM && n === 1) {
        h += '<div class="small muted" style="margin-top:8px">Pada seminar judul tidak ada diskusi. Tanggapi saran program studi dengan mengunggah perbaikan berkas di atas.</div>';
      } else if (isM) {
        h += '<div class="compose"><textarea data-note="' + n + '" placeholder="Tulis tanggapan, pertanyaan, atau ringkasan perbaikan untuk pembimbing…"></textarea>' +
          '<div class="row"><span class="grow"></span><button class="btn primary sm" data-send="' + n + '" data-busy="Mengirim…">Kirim ke pembimbing</button></div></div>';
      } else if ((isDosen && n > 1) || isAdmin) {
        var canDecide = n === aktif;
        var nextRev = (P.revisiKe || 0) + (st === 'REVISI' ? 0 : 1);
        var tetap = '';
        if (n === 1 && isAdmin && canDecide) {
          var dOpt = (D.dosen || []).map(function (x) { return { v: x.id, l: x.nama }; });
          tetap = '<div class="form-box" style="margin:8px 0"><div class="small" style="font-weight:700;margin-bottom:8px">Penetapan dosen pembimbing (diisi saat menyetujui seminar judul)</div>' +
            '<div class="grid2"><div class="field"><label class="f">Pembimbing 1</label><select data-tetap="1">' + opt(dOpt, t.p1_id || t.usul_p1_id, '— pilih dosen —') + '</select>' +
            '<div class="hint">Usulan mahasiswa: ' + esc(D.usul1 ? D.usul1.nama : '-') + '</div></div>' +
            '<div class="field"><label class="f">Pembimbing 2</label><select data-tetap="2">' + opt(dOpt, t.p2_id || t.usul_p2_id, '— pilih dosen —') + '</select>' +
            '<div class="hint">Usulan mahasiswa: ' + esc(D.usul2 ? D.usul2.nama : '-') + '</div></div></div>' +
            '<div class="grid2"><div class="field"><label class="f">Penguji</label><select data-tetap="pj">' + opt(dOpt, t.penguji_id || '', '— pilih dosen penguji —') + '</select>' +
            '<div class="hint">Harus berbeda dari kedua pembimbing.</div></div>' +
            '<div class="field"><label class="f">Nomor SK (otomatis)</label><div class="sk-no">' + esc(D.skBerikut || '—') + '</div>' +
            '<div class="hint">Nomor urut diberikan saat disetujui.</div></div></div>' +
            '<div class="alert info" style="margin:0"><b>Persetujuan ini berlaku sebagai SK Pembimbing.</b> Tanggal persetujuan (<b>' + fmtD(hariIni()) + '</b>) menjadi tanggal SK dan awal masa bimbingan (target ' + (hariIni() >= (S.meta.durasi.mulaiBaru || '') ? S.meta.durasi.ideal : (S.meta.durasi.lama || S.meta.durasi.ideal)) + ' bulan). Setelah disetujui, SK dapat langsung diunduh dalam PDF.</div></div>';
        }
        h += '<div class="compose"><textarea data-note="' + n + '" placeholder="' + (n === 1 ? 'Tulis saran program studi untuk mahasiswa (akan dapat dibaca dosen pembimbing yang ditetapkan)…' : 'Tulis saran/arahan untuk mahasiswa…') + '"></textarea>' + tetap +
          '<div class="row"><span class="small muted grow">' + (canDecide ? (n === 1 ? 'Setelah disetujui, SK Pembimbing terbit dengan nomor otomatis dan siap diunduh; pembimbing dan penguji menerima notifikasi.' : (isAdmin ? 'Persetujuan prodi menyelesaikan tahap ini tanpa menunggu pembimbing.' : 'Tahap selesai bila kedua pembimbing menyetujui.')) : '') + '</span>' +
          '<button class="btn sm" data-send="' + n + '" data-busy="Mengirim…">Kirim saran</button>' +
          (canDecide ? '<button class="btn warn sm" data-decide="Revisi" data-n="' + n + '" data-busy="Menyimpan…">Minta revisi' + (st === 'REVISI' ? '' : ' (ke-' + nextRev + ')') + '</button>' +
            '<button class="btn ok sm" data-decide="Disetujui" data-n="' + n + '" data-busy="Menyimpan…">✓ ' + (n === 1 ? 'Setujui & tetapkan pembimbing' : 'Setujui tahap ini') + '</button>' : '') +
          '</div></div>';
      }
    }
    return h + '</div></section>';
  }

  function docRow(D, n, d, canUpload) {
    var list = D.berkas.filter(function (b) { return b.tahap === n && b.jenis === d.jenis; });
    var latest = list[list.length - 1];
    var key = n + '|' + d.jenis;
    var accept = S.meta.ekstensi.map(function (e) { return '.' + e; }).join(',');
    var link = !!d.hanyaTautan;
    var host = function (u) { var m = String(u || '').match(/^https?:\/\/([^\/]+)/i); return m ? m[1].replace(/^www\./, '') : ''; };
    var h = '<div class="doc"><div><div class="dl">' + (link ? '🎬 ' : '') + esc(d.label) + (d.wajib ? '<span class="req" title="wajib">*</span>' : '') +
      (link ? ' <span class="chip nodot s-BELUM" style="font-size:11px">tautan</span>' : '') + '</div>' + (d.ket ? '<div class="small faint">' + esc(d.ket) + '</div>' : '');
    if (latest) {
      h += '<div class="file"><span class="ok-ic">✓</span><a href="' + esc(safeUrl(latest.url)) + '" target="_blank" rel="noopener">' +
        (link ? '▶ Tonton video' + (host(latest.url) ? ' (' + esc(host(latest.url)) + ')' : '') : esc(latest.nama)) + '</a>' +
        (latest.perbaikanKe ? ' <span class="chip nodot s-REVISI">perbaikan revisi ke-' + latest.perbaikanKe + '</span>' : '') +
        '<span class="faint"> · ' + (fmtSize(latest.ukuran) ? fmtSize(latest.ukuran) + ' · ' : '') + esc(latest.oleh) + ', ' + fmt(latest.waktu) + '</span>' +
        (list.length > 1 ? ' · <button class="btn link small" data-hist="' + key + '">riwayat ' + list.length + ' versi</button>' : '') + '</div>';
    } else {
      h += '<div class="none">Belum diunggah</div>';
    }
    h += '</div><div>' + (canUpload ? '<button class="btn sm" data-open-up="' + key + '">' + (link ? (latest ? '🔗 Ganti tautan' : '🔗 Isi tautan') : '⬆ ' + (latest ? 'Unggah versi baru' : 'Unggah')) + '</button>' : '') + '</div>';
    if (list.length > 1) {
      h += '<div class="hist" data-hist-box="' + key + '" hidden>' + list.slice().reverse().map(function (b, i) {
        return '<div>v' + (list.length - i) + ' — <a href="' + esc(safeUrl(b.url)) + '" target="_blank" rel="noopener">' + (link ? esc(b.url) : esc(b.nama)) + '</a> <span class="faint">· ' +
          (b.perbaikanKe ? '<b>perbaikan revisi ke-' + b.perbaikanKe + '</b> · ' : (b.peran === 'mahasiswa' ? 'pengajuan awal · ' : '')) + esc(b.oleh) + ', ' + fmt(b.waktu) + '</span></div>';
      }).join('') + '</div>';
    }
    if (canUpload && link) {
      h += '<div class="uploader" data-up="' + key + '"><input type="url" placeholder="https://youtu.be/…  atau  https://drive.google.com/…" style="min-width:320px">' +
        '<button class="btn primary sm" data-do-up="' + key + '" data-busy="Menyimpan…">Simpan tautan</button>' +
        '<button class="btn sm" data-cancel-up="' + key + '">Batal</button>' +
        '<div class="small faint" style="flex-basis:100%">Unggah video presentasi ke YouTube (boleh <i>Unlisted</i>) atau Google Drive (akses "siapa saja yang memiliki link"), lalu tempel tautannya.</div></div>';
    } else if (canUpload) {
      h += '<div class="uploader" data-up="' + key + '"><input type="file" accept="' + accept + '">' +
        '<span class="or">ATAU</span><input type="url" placeholder="tempel tautan Google Drive / OneDrive (https://…)">' +
        '<button class="btn primary sm" data-do-up="' + key + '" data-busy="Mengunggah…">Kirim</button>' +
        '<button class="btn sm" data-cancel-up="' + key + '">Batal</button>' +
        '<div class="small faint" style="flex-basis:100%">Maks. ' + S.meta.maksMB + ' MB (' + esc(S.meta.ekstensi.join(', ')) + '). Berkas lebih besar: unggah ke Drive lalu tempel tautannya (atur akses "siapa saja yang memiliki link").</div></div>';
    }
    return h + '</div>';
  }

  function noteHtml(c) {
    var sys = /^\[Pembaruan\]/.test(c.isi);
    var cls = sys ? 'sys' : (c.peran === 'mahasiswa' ? 'mahasiswa' : 'dosen-like');
    return '<div class="msg ' + cls + '"><div class="mh"><b>' + esc(c.oleh) + '</b><span class="role-chip ' + esc(c.peran) + '">' + esc(PERAN[c.peran] || c.peran) + '</span>' +
      (c.keputusan ? '<span class="chip k-' + esc(c.keputusan) + '">' + esc(c.keputusan === 'Disetujui' ? (c.tahap === 1 ? 'Menyetujui & menetapkan pembimbing' : 'Menyetujui tahap') : 'Meminta revisi' + (c.revisiKe ? ' ke-' + c.revisiKe : '')) + '</span>' : '') +
      '<time>' + fmt(c.waktu) + '</time></div>' +
      (c.isi ? '<div class="mb">' + esc(sys ? c.isi.replace(/^\[Pembaruan\]\s*/, '') : c.isi) + '</div>' : '') + '</div>';
  }

  function jalurInfo(j) {
    if (j === 'Publikasi') return '<b>Jalur Publikasi:</b> luaran berupa artikel yang <b>accepted/terbit</b> di jurnal <b>SINTA 1–3 atau Scopus</b> (bukti LoA/DOI) — <b>tanpa</b> buku laporan tesis dan <b>tanpa seminar hasil</b> (dari Seminar Proposal langsung ke Naskah &amp; Ujian Tesis). Bila artikel masih <i>under review</i>, mahasiswa tetap menyusun laporan sampai berstatus accepted.';
    if (j === 'Reguler') return '<b>Jalur Reguler:</b> luaran berupa <b>buku laporan tesis</b> dan satu artikel yang <b>sudah dikirim</b> ke jurnal <b>SINTA 4–6</b> (atau lebih tinggi); LoA dan extended abstract opsional. Melalui seluruh tahap termasuk seminar hasil.';
    return 'Pilih jalur untuk melihat ketentuan luaran.';
  }

  function tesisForm(D) {
    var t = D.tesis || {}, isAdmin = D.akses === 'admin';
    var dosen = D.dosen || [];
    var ditetapkan = D.progres.tahap[0].status === 'SELESAI';
    var dOpt = dosen.map(function (x) { return { v: x.id, l: x.nama }; });
    var pemb = '';
    if (isAdmin) {
      pemb = ditetapkan || t.p1_id
        ? '<div class="grid2"><div class="field"><label class="f">Dosen pembimbing 1 (ditetapkan prodi)</label><select name="p1_id">' + opt(dOpt, t.p1_id, '— pilih dosen —') + '</select></div>' +
          '<div class="field"><label class="f">Dosen pembimbing 2 (ditetapkan prodi)</label><select name="p2_id">' + opt(dOpt, t.p2_id, '— pilih dosen —') + '</select></div></div>' +
          '<div class="hint" style="margin:-6px 0 12px">Ubah hanya bila ada penggantian pembimbing; dosen baru akan menerima notifikasi.</div>' +
          '<div class="field"><label class="f">Dosen penguji</label><select name="penguji_id">' + opt(dOpt, t.penguji_id || '', '— pilih dosen penguji —') + '</select>' +
          '<div class="hint">Tercantum pada SK Pembimbing; harus berbeda dari kedua pembimbing.</div></div>' +
          '<div class="grid2"><div class="field"><label class="f">Tanggal SK pertama (periode 1)</label><input type="date" name="tgl_sk" value="' + esc(t.tgl_sk || '') + '">' +
          '<div class="hint">Koreksi bila salah input. Perpanjangan SK lewat tombol "Perbarui SK" di kotak Lama proses.</div></div>' +
          '<div class="field"><label class="f">Nomor SK pertama</label><input type="text" name="no_sk" value="' + esc(t.no_sk || '') + '"><div class="hint">Diberikan otomatis saat seminar judul disetujui.</div></div></div>'
        : '<div class="field"><label class="f">Usulan pembimbing dari mahasiswa</label>' + esc(D.usul1 ? D.usul1.nama : '-') + ' / ' + esc(D.usul2 ? D.usul2.nama : '-') +
          '<div class="hint">Penetapan pembimbing dilakukan saat menyetujui seminar judul (kotak keputusan di bawah).</div></div>';
    } else if (ditetapkan) {
      pemb = '<div class="field"><label class="f">Dosen pembimbing (ditetapkan program studi)</label>' +
        '1. ' + esc(D.p1 ? D.p1.nama : '-') + '<br>2. ' + esc(D.p2 ? D.p2.nama : '-') + '</div>';
    } else {
      pemb = '<div class="grid2"><div class="field"><label class="f">Usulan dosen pembimbing 1</label><select name="usul_p1_id">' + opt(dOpt, t.usul_p1_id, '— pilih dosen —') + '</select></div>' +
        '<div class="field"><label class="f">Usulan dosen pembimbing 2</label><select name="usul_p2_id">' + opt(dOpt, t.usul_p2_id, '— pilih dosen —') + '</select></div></div>' +
        '<div class="hint" style="margin:-6px 0 12px">Dosen pembimbing ditetapkan oleh program studi saat seminar judul disetujui; dapat berbeda dari usulan.</div>';
    }
    return '<div class="sub-h">Data tesis</div><form class="form-box" id="fTesis">' +
      '<div class="field"><label class="f">Judul tesis</label><textarea name="judul" rows="2" required class="kapital">' + esc(t.judul || '') + '</textarea>' +
        '<div class="hint">Judul otomatis disimpan dalam huruf kapital.</div></div>' +
      '<div class="field"><label class="f">Jalur tesis</label><select name="jalur" id="selJalur">' + opt(S.meta.jalur, t.jalur, '— pilih jalur —') + '</select>' +
      '<div class="hint" id="jalurInfo">' + jalurInfo(t.jalur) + '</div></div>' + pemb +
      (!dosen.length ? '<div class="alert warn" style="margin-bottom:12px">Belum ada akun dosen aktif. Hubungi admin prodi.</div>' : '') +
      '<div class="row"><span class="grow small muted">' + (isAdmin ? 'Perubahan oleh prodi tercatat di riwayat bimbingan.' : (D.tesis ? 'Setiap perubahan tercatat di riwayat.' : '')) + '</span>' +
      '<button class="btn primary" type="submit" data-busy="Menyimpan…">' + (D.tesis ? 'Simpan perubahan' : 'Simpan & ajukan ke program studi') + '</button></div></form>';
  }

  /** Hasil ujian tesis (diisi Pembimbing 1 di Luaran Akhir) → Berita Acara Sidang Tesis. */
  function ujianBox(D, isAdmin) {
    var t = D.tesis, list = D.ujian || [], last = list[list.length - 1];
    var isP1 = S.user && t.p1_id === S.user.id, bisaUnduh = isAdmin || D.akses === 'pimpinan';
    var terbuka = D.progres.aktif >= 5 || list.length;
    if (!terbuka && !isAdmin) return '';
    var h = '<div class="ujian-box"><div class="uj-h"><b>Hasil Ujian Tesis</b><span class="small muted">diisi Pembimbing 1 · menjadi Berita Acara Sidang Tesis</span></div>';
    if (!list.length) h += '<p class="small muted" style="margin:6px 0 0">' + (D.progres.aktif >= 5 ? 'Belum ada hasil ujian.' : 'Tersedia setelah tahap Naskah &amp; Ujian Tesis disetujui.') + '</p>';
    h += list.map(function (u) {
      var lulus = u.hasil === 'Lulus';
      return '<div class="uj-row"><div class="uj-badge ' + (lulus ? 'ok' : 'bad') + '">' + (lulus ? 'LULUS' : 'TIDAK LULUS') + '</div>' +
        '<div class="uj-info"><div><b>Ujian' + (list.length > 1 ? ' ke-' + u.ke : '') + '</b> · ' + hariID(u.tanggal) + ', ' + fmtD(u.tanggal) + ' pukul ' + esc(u.jam) + ' WIB · Nilai <b>' + esc(u.nilai) + '</b></div>' +
        '<div class="small muted">Berita Acara No. ' + esc(u.no_ba) + (u.oleh ? ' · dicatat ' + esc(u.oleh) : '') + (u.diubah ? ' · dikoreksi ' + fmt(u.diubah) : '') + '</div>' +
        (u.catatan ? '<div class="uj-cat">' + esc(u.catatan).replace(/\n/g, '<br>') + '</div>' : '') + '</div>' +
        '<div class="uj-act">' + (function () {
          var tt = ttdOf(D, 'BA:' + u.id), sah = tt && tt.status === 'Ditandatangani';
          return (bisaUnduh || sah ? '<button class="btn sm' + (u === last ? ' primary' : '') + '" data-unduh-ba="' + esc(u.id) + '" data-busy="Menyiapkan PDF…">⬇ Unduh Berita Acara (PDF)</button>' : '') +
            ttdChip(tt) + (isAdmin ? ttdAksiAdmin(tt, 'BA', u.id) : '');
        })() +
        ((isP1 || isAdmin) && u === last ? '<button class="btn sm" data-ujian-edit="' + esc(u.id) + '">Koreksi</button>' : '') + '</div></div>';
    }).join('');
    if ((isP1 || isAdmin) && D.progres.aktif >= 5 && (!last || last.hasil !== 'Lulus') && !(D.progres.ba && !list.length))
      h += '<div class="row" style="margin-top:10px"><button class="btn primary sm" data-ujian-baru="1">＋ Isi hasil ujian' + (last ? ' ulang (ke-' + (last.ke + 1) + ')' : '') + '</button></div>';
    return h + '</div>';
  }
  function formUjian(D, u) {
    var M = S.meta, nilai = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'D', 'E'];
    u = u || { tanggal: hariIni(), jam: '', hasil: '', nilai: '', catatan: '' };
    modal('<h3>' + (u.id ? 'Koreksi hasil ujian tesis' : 'Hasil ujian tesis') + '</h3>' +
      '<p class="small muted" style="margin-top:-4px">' + esc(D.mahasiswa.nama) + ' (' + esc(D.mahasiswa.username || '') + ') · ' + esc(D.tesis.judul) + '</p>' +
      '<form id="fUjian"><div class="grid2"><div class="field"><label class="f">Tanggal ujian</label><input type="date" name="tanggal" value="' + esc(u.tanggal) + '" max="' + hariIni() + '" required></div>' +
      '<div class="field"><label class="f">Pukul (WIB)</label><input type="time" name="jam" value="' + esc(String(u.jam || '').replace('.', ':')) + '" required></div></div>' +
      '<div class="field"><label class="f">Hasil</label><div class="row" style="gap:18px">' + (M.hasilUjian || ['Lulus', 'Tidak Lulus']).map(function (x) {
        return '<label class="row small" style="gap:6px"><input type="radio" name="hasil" value="' + x + '"' + (u.hasil === x ? ' checked' : '') + ' required> ' + x + '</label>';
      }).join('') + '</div></div>' +
      '<div class="field"><label class="f">Nilai</label><input type="text" name="nilai" list="dlNilai" value="' + esc(u.nilai) + '" maxlength="10" required style="max-width:140px">' +
      '<datalist id="dlNilai">' + nilai.map(function (x) { return '<option value="' + x + '">'; }).join('') + '</datalist></div>' +
      '<div class="field"><label class="f">Catatan <span class="small muted" style="font-weight:500">(opsional)</span></label><textarea name="catatan" rows="3" maxlength="1000">' + esc(u.catatan) + '</textarea></div>' +
      '<p class="small muted">' + (u.id ? 'Nomor Berita Acara tetap ' + esc(u.no_ba) + '.' : 'Nomor Berita Acara diberikan otomatis.') + ' Bila LULUS, tesis dinyatakan selesai. Mahasiswa, Pembimbing 2, penguji, dan admin prodi menerima email.</p>' +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Menyimpan…">Simpan hasil ujian</button></div></form>',
      function (d) {
        if (!d.hasil) return Promise.reject(new Error('Pilih hasil ujian.'));
        if (!confirm('Simpan hasil ujian ' + D.mahasiswa.nama + ': ' + d.hasil.toUpperCase() + ', nilai ' + d.nilai.toUpperCase() + '?')) return Promise.reject(new Error('Dibatalkan.'));
        d.tesis_id = D.tesis.id; if (u.id) d.id = u.id;
        return api('simpanUjian', d).then(function (nd) { renderDetail(nd); toast('Hasil ujian disimpan' + (d.hasil === 'Lulus' ? '; tesis dinyatakan selesai.' : '.'), 'ok'); });
      });
  }
  function unduhBA(tesisId, ujianId, btn) {
    return busy(btn, function () {
      return Promise.all([api('dataBA', { tesis_id: tesisId, ujian_id: ujianId || '' }), siapkanPustakaSK()]).then(function (r) {
        var d = r[0], doc = window.pdfMake.createPdf(window.SKPDF.docBA(d));
        return Promise.resolve(doc.download(window.SKPDF.namaBerkasBA(d))).then(function () {
          toast('Berita Acara No. ' + d.nomor + (d.ttd ? ' (disahkan elektronik)' : d.statusTtd ? ' (DRAF, menunggu pengesahan)' : '') + ' diunduh.', 'ok');
          if (S.user.role === 'admin') doc.getBase64().then(function (b64) { return api('arsipBA', { tesis_id: tesisId, ujian_id: ujianId || '', base64: b64 }); }).catch(function () { });
          return true;
        });
      });
    });
  }

  /** SK Berita Acara ujian (data lama/SIKAP tanpa catatan ujian) — diisi admin prodi, terlihat semua pihak. */
  function baBox(D, isAdmin) {
    var t = D.tesis, ba = D.progres.ba;
    var info = ba ? '<div class="alert ok" style="margin-bottom:12px"><b>SK Berita Acara Ujian' + (ba.no ? ' No. ' + esc(ba.no) : '') + '</b>, tanggal ' + fmtD(ba.tgl) + '. Tesis dinyatakan selesai.' +
      (ba.no && (isAdmin || D.akses === 'pimpinan') ? ' <button class="btn sm" data-unduh-ba="" data-busy="Menyiapkan PDF…" style="margin-left:6px">⬇ Unduh Berita Acara (PDF)</button>' : '') + '</div>' : '';
    if (!isAdmin) return info;
    return info + '<div class="form-box ba-box" style="margin-bottom:14px"><div class="small" style="font-weight:700;margin-bottom:8px">SK Berita Acara Ujian Tesis <span class="muted" style="font-weight:500">(pencatatan manual untuk data lama)</span></div>' +
      '<div class="grid2"><div class="field"><label class="f">Nomor SK Berita Acara Ujian</label><input type="text" data-ba="no" value="' + esc(t.no_ba || '') + '" placeholder="mis. 006/BS/FT-UJB/XI/2026"></div>' +
      '<div class="field"><label class="f">Tanggal SK Berita Acara Ujian</label><input type="date" data-ba="tgl" value="' + esc(t.tgl_ba || '') + '" max="' + hariIni() + '"></div></div>' +
      '<div class="row"><span class="grow small muted">Bila diisi, seluruh tahap dinyatakan <b>selesai</b> dan lama proses dihitung sampai tanggal ini. Kosongkan lalu simpan untuk membatalkan.</span>' +
      '<button class="btn sm primary" data-simpan-ba="1" data-busy="Menyimpan…">Simpan</button></div></div>';
  }

  function publikasiSection(D) {
    var p = D.publikasi || {}, t = D.tesis || {}, M = S.meta;
    var isM = D.akses === 'mahasiswa';
    var h = '<div class="sub-h">Data publikasi artikel</div>';
    var warn = [];
    if (p.jurnal) {
      if (t.jalur === 'Publikasi' && M.indeksPublikasi.indexOf(p.indeks) < 0) warn.push('Jalur Publikasi mensyaratkan jurnal SINTA 1–3 atau Scopus. Pertimbangkan pindah ke jalur Reguler bila jurnal tujuan SINTA 4–6.');
      if (t.jalur === 'Publikasi' && ['Submitted', 'Under Review', 'Revisi'].indexOf(p.status) >= 0) warn.push('Artikel belum accepted. Sesuai ketentuan prodi, mahasiswa tetap menyusun laporan tesis hingga artikel berstatus accepted.');
      if (p.status === 'Rejected') warn.push('Artikel ditolak. Perbarui data bila sudah dikirim ke jurnal lain.');
    }
    if (warn.length) h += '<div class="alert warn" style="margin-bottom:10px"><ul style="margin:0">' + warn.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></div>';

    if (!isM) {
      if (!p.jurnal) return h + '<div class="small faint" style="margin-bottom:8px">Mahasiswa belum mengisi data publikasi.</div>';
      return h + '<div class="form-box"><div class="grid2 small">' +
        kv('Judul artikel', p.judul_artikel) + kv('Jurnal', p.jurnal + (p.issn ? ' (ISSN ' + p.issn + ')' : '')) +
        kv('Indeks', p.indeks) + kv('Status', p.status) + kv('Tanggal submit', p.tgl_submit ? fmtD(p.tgl_submit) : '-') +
        kv('Vol/No/Tahun', p.vol_no_thn) + kv('Peran penulis', p.peran_penulis) +
        '<div class="field"><label class="f">DOI / URL</label>' + (p.doi_url ? '<a href="' + esc(/^10\./.test(p.doi_url) ? 'https://doi.org/' + p.doi_url : safeUrl(p.doi_url)) + '" target="_blank" rel="noopener">' + esc(p.doi_url) + '</a>' : '-') + '</div>' +
        '</div><div class="small faint">Diperbarui ' + fmt(p.diperbarui) + '</div></div>';
    }
    if (!D.tesis) return h + '<div class="small faint">Simpan data tesis terlebih dahulu.</div>';
    return h + '<form class="form-box" id="fPub">' +
      '<div class="field"><label class="f">Judul artikel</label><input type="text" name="judul_artikel" value="' + esc(p.judul_artikel || '') + '"></div>' +
      '<div class="grid2"><div class="field"><label class="f">Nama jurnal</label><input type="text" name="jurnal" value="' + esc(p.jurnal || '') + '" required></div>' +
      '<div class="field"><label class="f">ISSN / e-ISSN</label><input type="text" name="issn" value="' + esc(p.issn || '') + '"></div></div>' +
      '<div class="grid3"><div class="field"><label class="f">Indeks jurnal</label><select name="indeks">' + opt(M.indeks, p.indeks, '— pilih —') + '</select></div>' +
      '<div class="field"><label class="f">Status artikel</label><select name="status">' + opt(M.statusPublikasi, p.status, '— pilih —') + '</select></div>' +
      '<div class="field"><label class="f">Tanggal submit</label><input type="date" name="tgl_submit" value="' + esc(p.tgl_submit || '') + '"></div></div>' +
      '<div class="grid3"><div class="field"><label class="f">DOI / URL artikel</label><input type="text" name="doi_url" value="' + esc(p.doi_url || '') + '" placeholder="10.xxxx/… atau https://…"></div>' +
      '<div class="field"><label class="f">Vol / No / Tahun</label><input type="text" name="vol_no_thn" value="' + esc(p.vol_no_thn || '') + '" placeholder="Vol. 12 No. 2 (2026)"></div>' +
      '<div class="field"><label class="f">Peran penulis</label><select name="peran_penulis">' + opt(['Penulis pertama', 'Corresponding author', 'Penulis anggota'], p.peran_penulis, '— pilih —') + '</select></div></div>' +
      '<div class="row"><span class="grow small muted">' + (p.diperbarui ? 'Terakhir diperbarui ' + fmt(p.diperbarui) + '. ' : '') + 'Perubahan status tercatat di riwayat bimbingan.</span>' +
      '<button class="btn primary" type="submit" data-busy="Menyimpan…">Simpan data publikasi</button></div></form>';
  }
  function kv(k, v) { return '<div class="field"><label class="f">' + esc(k) + '</label>' + esc(v || '-') + '</div>'; }

  function readFileB64(file) {
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { res(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { rej(new Error('Gagal membaca berkas.')); };
      r.readAsDataURL(file);
    });
  }

  function bindDetail() {
    var D = S.D;
    var after = function (msg) { return function (nd) { renderDetail(nd); if (msg) toast(msg, 'ok'); }; };

    app.onclick = function (e) {
      var el = e.target.closest('[data-toggle],[data-step],[data-open-up],[data-cancel-up],[data-do-up],[data-hist],[data-send],[data-decide],[data-rekap],[data-perpanjang],[data-simpan-ba],[data-unduh-sk],[data-unduh-ba],[data-ujian-baru],[data-ujian-edit],[data-ajukan-ttd],[data-batal-ttd],[data-perbaiki-sk],[data-bayar-sk]');
      if (!el) return;
      var ds = el.dataset;
      if (ds.bayarSk) { modalBayarSK(D.tesis.id, Number(ds.bayarSk), D.mahasiswa.nama, function (nd) { renderDetail(nd); }); return; }
      if (ds.perbaikiSk) {
        S.open.add(1); renderDetail(D);
        var ft = $('#fTesis');
        if (ft) { ft.scrollIntoView({ behavior: 'smooth', block: 'center' }); ft.classList.add('sorot'); setTimeout(function () { ft.classList.remove('sorot'); }, 2500); var sel = $('select[name=p1_id]', ft); if (sel) sel.focus(); }
        return;
      }
      if (ds.ajukanTtd) {
        var pr = ds.ajukanTtd.split('|');
        busy(el, function () { return api('ajukanTTD', { jenis: pr[0], tesis_id: D.tesis.id, ref: pr[1] }).then(after('Dokumen diajukan ke pejabat untuk ditandatangani secara elektronik.')); });
        return;
      }
      if (ds.batalTtd) {
        if (!confirm('Batalkan pengajuan tanda tangan elektronik dokumen ini?\nDokumen dapat dicetak tanpa tanda air DRAF untuk ditandatangani basah.')) return;
        busy(el, function () { return api('batalkanTTD', { id: ds.batalTtd }).then(after('Pengajuan tanda tangan dibatalkan.')); });
        return;
      }
      if (ds.unduhSk) { unduhSK(D.tesis.id, Number(ds.unduhSk), el); return; }
      if (ds.unduhBa !== undefined) { unduhBA(D.tesis.id, ds.unduhBa, el); return; }
      if (ds.ujianBaru) { formUjian(D, null); return; }
      if (ds.ujianEdit) { formUjian(D, (D.ujian || []).filter(function (x) { return x.id === ds.ujianEdit; })[0]); return; }
      if (ds.simpanBa) {
        var bNo = $('input[data-ba="no"]').value.trim(), bTgl = $('input[data-ba="tgl"]').value;
        if (bNo && !bTgl) { toast('Isi tanggal SK Berita Acara ujian.', 'err'); return; }
        if (bTgl && !confirm('Catat SK Berita Acara Ujian' + (bNo ? ' No. ' + bNo : '') + ' tanggal ' + fmtD(bTgl) + ' untuk ' + D.mahasiswa.nama + '?\nSeluruh tahap tesis akan dinyatakan selesai.')) return;
        if (!bTgl && D.progres.ba && !confirm('Hapus SK Berita Acara? Tesis ' + D.mahasiswa.nama + ' akan kembali berstatus berjalan.')) return;
        busy(el, function () { return api('adminSimpanBA', { tesis_id: D.tesis.id, no_ba: bNo, tgl_ba: bTgl }).then(after(bTgl ? 'SK Berita Acara disimpan; tesis dinyatakan selesai.' : 'SK Berita Acara dihapus.')); });
        return;
      }
      if (ds.perpanjang) { perpanjangModal(D); return; }
      if (ds.rekap !== undefined) { S.rekapF = ds.rekap; var y = window.scrollY; renderDetail(S.D); window.scrollTo(0, y); return; }
      if (ds.toggle) {
        var n = Number(ds.toggle);
        if (S.open.has(n)) S.open.delete(n); else S.open.add(n);
        $('#stage-' + n).classList.toggle('open');
      } else if (ds.step) {
        var k = Number(ds.step); S.open.add(k);
        var sec = $('#stage-' + k); sec.classList.add('open'); sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (ds.openUp) {
        $('[data-up="' + ds.openUp + '"]').classList.add('show');
      } else if (ds.cancelUp) {
        $('[data-up="' + ds.cancelUp + '"]').classList.remove('show');
      } else if (ds.hist) {
        var hb = $('[data-hist-box="' + ds.hist + '"]'); hb.hidden = !hb.hidden;
      } else if (ds.doUp) {
        var box = $('[data-up="' + ds.doUp + '"]');
        var parts = ds.doUp.split('|');
        var fi = $('input[type=file]', box), file = fi && fi.files[0];
        var url = $('input[type=url]', box).value.trim();
        if (!file && !url) { toast(fi ? 'Pilih berkas atau tempel tautan.' : 'Tempel tautan video (https://…).', 'err'); return; }
        if (file && file.size > S.meta.maksMB * 1048576) { toast('Ukuran berkas melebihi ' + S.meta.maksMB + ' MB. Unggah ke Google Drive lalu tempel tautannya.', 'err'); return; }
        busy(el, function () {
          var base = { tesis_id: D.tesis && D.tesis.id, tahap: Number(parts[0]), jenis: parts[1] };
          var p = file ? readFileB64(file).then(function (b64) { base.nama = file.name; base.mime = file.type; base.base64 = b64; return base; })
            : Promise.resolve(Object.assign(base, { url: url }));
          return p.then(function (d) { return api('unggah', d); }).then(after(fi ? 'Berkas berhasil diunggah.' : 'Tautan disimpan.'));
        });
      } else if (ds.send) {
        var ta = $('textarea[data-note="' + ds.send + '"]');
        if (!ta.value.trim()) { toast('Tulis catatan terlebih dahulu.', 'err'); ta.focus(); return; }
        busy(el, function () {
          return api('catatan', { tesis_id: D.tesis.id, tahap: Number(ds.send), isi: ta.value }).then(after('Catatan terkirim.'));
        });
      } else if (ds.decide) {
        var n2 = ds.n, ta2 = $('textarea[data-note="' + n2 + '"]');
        if (ds.decide === 'Revisi' && !ta2.value.trim()) { toast('Tuliskan arahan revisi di kotak saran.', 'err'); ta2.focus(); return; }
        var extra = {};
        if (ds.decide === 'Disetujui' && n2 === '1') {
          var s1 = $('select[data-tetap="1"]'), s2 = $('select[data-tetap="2"]');
          if (!s1.value || !s2.value) { toast('Tetapkan dosen pembimbing 1 dan 2.', 'err'); return; }
          var sp = $('select[data-tetap="pj"]');
          if (s1.value === s2.value) { toast('Pembimbing 1 dan 2 harus berbeda.', 'err'); return; }
          if (!sp.value) { toast('Pilih dosen penguji.', 'err'); sp.focus(); return; }
          if (sp.value === s1.value || sp.value === s2.value) { toast('Penguji harus berbeda dari kedua pembimbing.', 'err'); sp.focus(); return; }
          extra = { p1_id: s1.value, p2_id: s2.value, penguji_id: sp.value };
          if (!confirm('Setujui seminar judul ' + D.mahasiswa.nama + ' dan tetapkan:\nPembimbing Utama: ' + s1.selectedOptions[0].text + '\nPembimbing Pendamping: ' + s2.selectedOptions[0].text +
            '\nPenguji: ' + sp.selectedOptions[0].text + '\n\nSK Pembimbing berlaku sejak ' + fmtD(hariIni()) + ' (nomor otomatis).\nPembimbing dan penguji akan menerima notifikasi.')) return;
        } else if (ds.decide === 'Disetujui' && ['2', '3', '4'].indexOf(n2) >= 0) {
          modalKonfirmasiTahap(D, Number(n2), ta2.value);
          return;
        } else if (ds.decide === 'Disetujui' && !confirm('Setujui tahap "' + stageName(Number(n2)) + '" untuk ' + D.mahasiswa.nama + '?')) return;
        busy(el, function () {
          return api('keputusan', Object.assign({ tesis_id: D.tesis.id, tahap: Number(n2), keputusan: ds.decide, isi: ta2.value }, extra))
            .then(function (nd) {
              after(ds.decide === 'Disetujui' ? (n2 === '1' ? 'Seminar judul disetujui; SK Pembimbing ditetapkan.' : 'Tahap disetujui.') : 'Permintaan revisi terkirim.')(nd);
              if (ds.decide === 'Disetujui' && n2 === '1') modalSKSiap(nd, 1);
            });
        });
      }
    };

    app.onchange = function (e) {
      if (e.target.id === 'selJalur') $('#jalurInfo').innerHTML = jalurInfo(e.target.value);
    };

    app.onsubmit = function (e) {
      e.preventDefault();
      var f = e.target, btn = $('button[type=submit]', f), d = formData(f);
      if (f.id === 'fTesis') {
        var sel = $$('select[disabled]', f);
        sel.forEach(function (s) { d[s.name] = s.value; });
        busy(btn, function () {
          if (D.akses === 'admin') return api('adminUbahTesis', Object.assign({ id: D.tesis.id }, d)).then(after('Data tesis diperbarui.'));
          return api('simpanTesis', d).then(after(D.tesis ? 'Perubahan disimpan.' : 'Data tesis tersimpan dan diajukan ke program studi.'));
        });
      } else if (f.id === 'fPub') {
        busy(btn, function () { return api('simpanPublikasi', d).then(after('Data publikasi disimpan.')); });
      }
    };
  }

  // ------------------------------------------------------------ dosen
  function viewDosen() {
    return api('bimbingan').then(function (L) {
      normRows(L);
      var perlu = L.filter(function (x) { return x.perluTinjau; }).length;
      var menunggu = L.filter(function (x) { return x.statusAktif === 'MENUNGGU'; }).length;
      var lulus = L.filter(function (x) { return x.selesai; }).length;
      var baru = L.filter(function (x) { return x.baru; });
      var kritis = L.filter(function (x) { return !x.selesai && (x.durasi.level === 'merah' || x.durasi.level === 'lewat'); }).length;
      var P1 = L.filter(function (x) { return x.peran === 'Pembimbing 1'; }), P2 = L.filter(function (x) { return x.peran === 'Pembimbing 2'; });
      app.innerHTML = '<div class="page-head"><div><h1>Mahasiswa bimbingan</h1><p>Mahasiswa yang ditetapkan program studi kepada Anda sebagai pembimbing 1 atau 2.</p></div></div>' +
        (baru.length ? '<div class="alert info" style="margin-bottom:16px"><b>' + baru.length + ' mahasiswa baru ditetapkan kepada Anda:</b> ' +
          baru.slice(0, 5).map(function (x) { return esc(x.nama) + ' (' + esc(x.peran) + ')'; }).join(', ') + (baru.length > 5 ? ', dan ' + (baru.length - 5) + ' lainnya' : '') +
          '. Buka masing-masing untuk membaca arahan program studi pada seminar judul; penanda "Baru ditetapkan" hilang setelah dibuka.</div>' : '') +
        '<div class="stats">' + stat(L.length, 'Total bimbingan', true) +
        statKlik(P1.length, 'Sebagai Pembimbing 1', 'Pembimbing 1') + statKlik(P2.length, 'Sebagai Pembimbing 2', 'Pembimbing 2') +
        stat(perlu, 'Ada aktivitas baru') + stat(menunggu, 'Menunggu persetujuan') + stat(kritis, 'Mendekati batas / SK habis') + '</div>' +
        rekapPeran(L) +
        '<div style="margin-top:16px">' + durasiWarn(L) + '</div>' +
        '<div class="row between" style="margin:24px 0 10px"><div class="section-title" style="margin:0">Daftar</div>' + legendDurasi() + '</div><div class="card">' +
        '<div class="toolbar"><input type="search" id="q" placeholder="Cari nama, NIM, atau judul…">' + durasiFilter() +
        '<select id="fTahap">' + opt([{ v: '', l: 'Semua tahap' }].concat(S.meta.tahap.filter(function (s) { return s.no > 1; }).map(function (s) { return { v: s.no, l: s.no + '. ' + s.nama }; })).concat([{ v: '6', l: 'Selesai' }])) + '</select>' +
        '<select id="fPeran">' + opt(['', 'Pembimbing 1', 'Pembimbing 2'].map(function (x) { return { v: x, l: x || 'Semua peran' }; })) + '</select>' +
        '<label class="row small" style="gap:6px"><input type="checkbox" id="fPerlu"> Hanya yang ada aktivitas baru</label></div>' +
        '<div class="table-wrap" id="tbl"></div></div>';
      var draw = function () {
        var q = $('#q').value.toLowerCase(), ft = $('#fTahap').value, fp = $('#fPeran').value, fn = $('#fPerlu').checked, fd = $('#fDur').value;
        var rows = L.filter(function (r) {
          return (!q || (r.nama + ' ' + r.nim + ' ' + r.judul).toLowerCase().indexOf(q) >= 0) &&
            (!ft || String(r.tahapAktif) === ft) && (!fp || r.peran === fp) && (!fn || r.perluTinjau) && (!fd || r.durasi.level === fd);
        });
        if (fd) rows.sort(urutDurasi);
        $('#tbl').innerHTML = rows.length ? studentTable(rows, true) : '<div class="empty">' + (L.length ? 'Tidak ada yang cocok dengan filter.' : 'Belum ada mahasiswa yang memilih Anda sebagai pembimbing.') + '</div>';
      };
      app.oninput = draw; app.onchange = function (e) { if (e.target.type !== 'search') draw(); };
      app.onclick = function (e) {
        var k = e.target.closest('[data-fperan]');
        if (k) { $('#fPeran').value = k.dataset.fperan; draw(); $('#tbl').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
        rowClick(e);
      };
      draw();
    });
  }

  function durasiFilter() {
    return '<select id="fDur">' + opt([{ v: '', l: 'Semua lama proses' }].concat(['hijau', 'kuning', 'merah', 'lewat', 'kosong'].map(function (l) { return { v: l, l: levelLabel(l) }; }))) + '</select>';
  }
  function durasiWarn(L) {
    var aktif = L.filter(function (r) { return r.id && r.p1 && !r.selesai; });
    var lewat = aktif.filter(function (r) { return r.durasi.level === 'lewat'; }), merah = aktif.filter(function (r) { return r.durasi.level === 'merah'; });
    if (!lewat.length && !merah.length) return '';
    var nm = function (a) { return a.slice(0, 6).map(function (r) { return esc(r.nama) + ' (SK-' + r.durasi.periode + ', ' + lamaTxt(r.durasi) + ')'; }).join(', ') + (a.length > 6 ? ', dan ' + (a.length - 6) + ' lainnya' : ''); };
    return '<div class="alert bad" style="margin-bottom:16px"><b>Peringatan lama proses (masa berlaku SK per periode)</b><ul>' +
      (lewat.length ? '<li><b>' + lewat.length + ' SK habis — perlu perpanjangan SK:</b> ' + nm(lewat) + '</li>' : '') +
      (merah.length ? '<li><b>' + merah.length + ' mendekati batas:</b> ' + nm(merah) + '</li>' : '') + '</ul></div>';
  }
  function legendDurasi() {
    return '<div class="legend">Lama sejak SK: ' + ['hijau', 'kuning', 'merah', 'lewat'].map(function (l) { return '<span class="dur dur-' + l + '">' + esc(levelLabel(l)) + '</span>'; }).join('') + '</div>';
  }
  function urutDurasi(a, b) { return (b.durasi && b.durasi.totalHari || -1) - (a.durasi && a.durasi.totalHari || -1); }

  function statKlik(v, l, peran) {
    return '<div class="card stat" data-fperan="' + esc(peran) + '" style="cursor:pointer" title="Tampilkan hanya mahasiswa sebagai ' + esc(peran) + '"><div class="v">' + v + '</div><div class="l">' + esc(l) + ' ›</div></div>';
  }
  /** Rekap jumlah bimbingan sebagai P1 / P2 per tahap dan per lama proses. */
  function rekapPeran(L) {
    var M = S.meta;
    var hit = function (peran, f) { return L.filter(function (r) { return (!peran || r.peran === peran) && f(r); }).length; };
    var semua = function () { return true; };
    var baris = [
        { l: 'Jumlah Total Bimbingan', f: semua, utama: true },
        { l: 'Jumlah Bimbingan Selesai Semua Tahap', f: function (r) { return r.selesai; }, utama: true },
        { l: 'Jumlah Bimbingan Ongoing', f: function (r) { return !r.selesai; }, utama: true }
      ].concat(M.tahap.filter(function (t) { return t.no > 1; }) // seminar judul ditangani prodi, tidak ditampilkan di dashboard dosen
      .map(function (t, i) { return { l: t.no + '. ' + t.nama, sub: true, sep: i === 0, f: function (r) { return !r.selesai && r.tahapAktif === t.no; } }; }))
      .concat(['hijau', 'kuning', 'merah', 'lewat', 'kosong'].map(function (lv, i) {
        return { l: '<span class="dur dur-' + lv + '">' + esc(levelLabel(lv)) + '</span>', raw: true, sep: i === 0, f: function (r) { return !r.selesai && r.durasi.level === lv; } };
      }));
    var sel = function (n, peran) { return n ? '<b>' + n + '</b>' : '<span class="faint">0</span>'; };
    return '<div class="card" style="margin-top:16px"><div class="pad" style="padding-bottom:8px"><h3 style="font-size:15px">Rekap bimbingan per peran</h3>' +
      '<p class="small muted mt0" style="margin-top:4px">Jumlah mahasiswa saat Anda sebagai Pembimbing 1 dan Pembimbing 2. Bimbingan ongoing dirinci menurut tahap dan lama proses sejak SK.</p></div>' +
      '<div class="table-wrap"><table class="t compact"><thead><tr><th></th><th style="text-align:right">Pembimbing 1</th><th style="text-align:right">Pembimbing 2</th><th style="text-align:right">Total</th></tr></thead><tbody>' +
      baris.map(function (b) {
        var a = hit('Pembimbing 1', b.f), c = hit('Pembimbing 2', b.f);
        var gaya = [b.sep ? 'border-top:2px solid var(--line)' : '', b.utama ? 'background:#f7f9fc' : ''].filter(Boolean).join(';');
        var lbl = b.raw ? b.l : esc(b.l);
        return '<tr' + (gaya ? ' style="' + gaya + '"' : '') + '><td' + (b.sub ? ' style="padding-left:28px"' : '') + '>' + (b.utama ? '<b>' + lbl + '</b>' : lbl) + '</td>' +
          '<td style="text-align:right">' + sel(a) + '</td><td style="text-align:right">' + sel(c) + '</td><td style="text-align:right">' + sel(a + c) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>';
  }

  function statPn(v, l, f) { return '<button type="button" class="card stat stat-pn' + (v ? ' ada' : '') + '" data-fpn="' + f + '" title="Tampilkan daftar"><div class="v">' + v + '</div><div class="l">' + esc(l) + ' →</div></button>'; }
  function stat(v, l, hl) { return '<div class="card stat' + (hl ? ' hl' : '') + '"><div class="v">' + v + '</div><div class="l">' + esc(l) + '</div></div>'; }

  function studentTable(rows, dosenView) {
    return '<table class="t"><thead><tr><th>Mahasiswa</th><th>Judul & jalur</th>' + (dosenView ? '<th>Peran Anda</th>' : '<th>Pembimbing</th>') +
      '<th>Tahap saat ini</th><th>Progres</th><th>Lama sejak SK</th><th>Aktivitas</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr class="click" data-id="' + esc(r.id) + '"><td><b>' + (r.perluTinjau ? '<span class="dot-new" title="' + (dosenView ? 'Ada aktivitas baru' : 'Perlu keputusan/tindak lanjut prodi') + '"></span>' : '') + esc(r.nama) + '</b>' +
          (dosenView && r.baru ? ' <span class="chip nodot s-MENUNGGU">Baru ditetapkan</span>' : '') + '<div class="small muted">' + esc(r.nim) + (r.angkatan ? ' · ' + esc(r.angkatan) : '') + '</div></td>' +
          '<td class="judul"><b>' + (r.judul ? esc(r.judul) : '<span class="faint">—</span>') + '</b>' + (r.jalur ? '<span class="chip nodot j-' + esc(r.jalur) + '" style="margin-top:4px">' + esc(r.jalur) + '</span>' : '') +
          (r.statusPublikasi ? ' <span class="small muted">· ' + esc(r.statusPublikasi) + (r.indeks ? ' (' + esc(r.indeks) + ')' : '') + '</span>' : '') + '</td>' +
          (dosenView ? '<td class="small">' + esc(r.peran) + '</td>' : '<td class="small">' + (r.p1 ? esc(r.p1) + '<br><span class="muted">' + esc(r.p2 || '') + '</span>'
            : (r.usul1 ? '<span class="faint">Usulan:</span> ' + esc(r.usul1) + '<br><span class="faint">' + esc(r.usul2 || '') + '</span>' : '<span class="faint">—</span>')) + '</td>') +
          '<td>' + (r.tahapAktif >= 1 && r.tahapAktif <= 5 ? '<div class="small" style="font-weight:700;margin-bottom:3px">' + r.tahapAktif + '. ' + esc(stageName(r.tahapAktif)) + '</div>' : '') + chip(r.statusAktif, r.revisiKe) + (r.tgl_ba ? '<div class="small muted" style="margin-top:3px">Berita acara ' + fmtD(r.tgl_ba) + '</div>' : '') + '</td>' +
          '<td class="mini-prog"><div class="bar-track"><div class="bar-fill" style="width:' + r.persen + '%"></div></div><small>' + r.persen + '%</small></td>' +
          '<td>' + (r.id && r.p1 ? durasiChip(r.durasi) : '<span class="faint small">—</span>') + '</td>' +
          '<td class="small muted">' + (r.aktivitas ? fmt(r.aktivitas) : '-') + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function rowClick(e) {
    var tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    if (!tr.dataset.id) { toast('Mahasiswa ini belum mengisi data tesis.'); return; }
    go('#/tesis/' + tr.dataset.id);
  }

  // ------------------------------------------------------------ admin
  function viewAdmin() {
    return api('adminRingkasan').then(function (R) {
      var L = normRows(R.mahasiswa), M = S.meta;
      var belum = L.filter(function (r) { return !r.id; }).length;
      var lulus = L.filter(function (r) { return r.selesai; }).length;
      var jalan = L.length - belum - lulus;
      var keputusan = L.filter(function (r) { return r.perluTinjau; }).length;
      var berjalanSK = L.filter(function (r) { return r.id && r.p1 && !r.selesai; });
      var kritis = berjalanSK.filter(function (r) { return r.durasi.level === 'merah' || r.durasi.level === 'lewat'; }).length;
      var durDist = ['hijau', 'kuning', 'merah', 'lewat', 'kosong'].map(function (l) { return { l: levelLabel(l), v: berjalanSK.filter(function (r) { return r.durasi.level === l; }).length }; });
      var dist = [{ l: 'Belum mengisi', v: belum }].concat(M.tahap.map(function (s) {
        return { l: s.no + '. ' + s.nama, v: L.filter(function (r) { return r.id && r.tahapAktif === s.no; }).length };
      })).concat([{ l: 'Selesai', v: lulus }]);
      var jal = M.jalur.map(function (j) { return { l: 'Jalur ' + j, v: L.filter(function (r) { return r.jalur === j; }).length }; });
      var pubs = M.statusPublikasi.map(function (s) { return { l: s, v: L.filter(function (r) { return r.statusPublikasi === s; }).length }; }).filter(function (x) { return x.v; });

      var nPlot = L.filter(function (r) { return r.id && !r.p1; }).length;
      var nSkMenunggu = L.filter(function (r) { return r.p1 && r.ttdSK === 'Menunggu'; }).length, nSkKembali = L.filter(function (r) { return r.p1 && r.ttdSK === 'Dikembalikan'; }).length;
      var nSkBelum = nSkMenunggu + nSkKembali;
      var isAdm = S.user.role === 'admin';
      var pending = isAdm ? L.filter(function (r) { return r.aktifAkun === false && !r.id; }) : [];
      var banVerif = pending.length ? '<div class="alert warn" style="margin-bottom:16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span class="grow"><b>' + pending.length +
        ' pendaftar baru menunggu verifikasi:</b> ' + pending.slice(0, 5).map(function (r) { return esc(r.nama) + ' (' + esc(r.nim) + ')'; }).join(', ') + (pending.length > 5 ? ', …' : '') +
        '</span><a class="btn sm primary" href="#/pengguna/verifikasi">Verifikasi sekarang</a></div>' : '';
      var banEmail = isAdm && !S.user.email ? '<div class="alert info" style="margin-bottom:16px">Email admin belum diisi, sehingga notifikasi pendaftar baru & pengajuan judul tidak terkirim. Isi di menu <a href="#/akun"><b>Akun</b></a>.</div>' : '';
      var dsnTanpaEmail = isAdm ? (R.users || []).filter(function (u) { return u.role === 'dosen' && u.aktif && !u.email; }) : [];
      var banDosen = dsnTanpaEmail.length ? '<div class="alert warn" style="margin-bottom:16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span class="grow"><b>' +
        dsnTanpaEmail.length + ' dosen belum memiliki email</b>, sehingga tidak menerima notifikasi penetapan bimbingan dan unggahan mahasiswa: ' +
        dsnTanpaEmail.slice(0, 6).map(function (u) { return esc(u.nama.split(',')[0]); }).join(', ') + (dsnTanpaEmail.length > 6 ? ', …' : '') +
        '</span><a class="btn sm primary" href="#/pengguna/tanpa-email">Lengkapi email</a></div>' : '';
      app.innerHTML = peringatanBackend() + banVerif + banEmail + banDosen + '<div class="page-head"><div><h1>Ringkasan progres tesis</h1><p>' + esc(M.prodi) + '</p></div>' +
        '<button class="btn" id="btnCsv">⬇ Unduh CSV</button></div>' +
        '<div class="stats">' + stat(L.length, 'Mahasiswa terdaftar', true) + stat(keputusan, 'Seminar judul perlu tindak lanjut prodi') + stat(jalan, 'Sedang berjalan') + stat(berjalanSK.filter(function (r) { return r.durasi.perluPerpanjangan; }).length, 'Perlu perpanjangan SK') + stat(berjalanSK.filter(function (r) { return r.durasi.level === 'merah'; }).length, 'Mendekati batas masa SK') + stat(lulus, 'Selesai semua tahap') + '</div>' +
        '<div class="stats stats-pn">' + statPn(nPlot, 'Belum diplot dosen pembimbing', 'belum_plot') + statPn(nSkMenunggu, 'SK menunggu tanda tangan Dekan', 'sk_menunggu') +
        statPn(nSkKembali, 'SK dikembalikan Dekan', 'sk_dikembalikan') + '</div>' +
        '<div style="margin-top:16px">' + durasiWarn(L) + '</div>' +
        '<div class="grid2" style="gap:16px;margin-top:16px">' +
        '<div class="card pad"><h3 style="font-size:15px;margin-bottom:14px">Sebaran tahap saat ini</h3>' + bars(dist) + '</div>' +
        '<div class="card pad"><h3 style="font-size:15px;margin-bottom:14px">Jalur tesis</h3>' + bars(jal) +
        '<h3 style="font-size:15px;margin:20px 0 14px">Status publikasi</h3>' + (pubs.length ? bars(pubs) : '<div class="small faint">Belum ada data publikasi.</div>') + '</div></div>' +
        '<div class="card pad" style="margin-top:16px"><h3 style="font-size:15px;margin-bottom:4px">Lama proses sejak SK (tesis yang sedang berjalan)</h3>' +
        '<p class="small muted mt0" style="margin-bottom:14px">' + masaSKTxt() + ' Lewat batas = masuk periode berikutnya dan SK harus diperbarui (dengan bukti pembayaran baru).</p>' + barsDur(durDist) +
        '<div class="small muted" style="margin-top:12px">Periode SK: ' + [1, 2, 3].map(function (k) { return 'ke-' + k + (k === 3 ? '+' : '') + ': <b>' + berjalanSK.filter(function (r) { return k === 3 ? r.durasi.periode >= 3 : r.durasi.periode === k; }).length + '</b>'; }).join(' · ') + '</div></div>' +
        '<div class="section-title">Beban bimbingan dosen</div><div class="card table-wrap">' +
        (R.beban.length ? '<table class="t"><thead><tr><th>Dosen</th><th>Pembimbing 1</th><th>Pembimbing 2</th><th>Total</th><th>Selesai</th><th>Ongoing</th></tr></thead><tbody>' +
          R.beban.map(function (b) {
            var og = b.p1 + b.p2 - b.selesai, rinci = b.selesai1 !== undefined ? '<div class="small muted">P1 ' + (b.p1 - b.selesai1) + ' · P2 ' + (b.p2 - b.selesai2) + '</div>' : '';
            return '<tr><td><b>' + esc(b.nama) + '</b>' + (b.aktif ? '' : ' <span class="chip s-BELUM">nonaktif</span>') + '</td><td>' + b.p1 + '</td><td>' + b.p2 + '</td><td><b>' + (b.p1 + b.p2) + '</b></td><td>' + b.selesai + '</td>' +
              '<td><b>' + og + '</b>' + (og ? rinci : '') + '</td></tr>';
          }).join('') +
          '</tbody></table>' : '<div class="empty">Belum ada akun dosen. Tambahkan di menu <a href="#/pengguna">Pengguna</a>.</div>') + '</div>' +
        '<div class="section-title">Seluruh mahasiswa</div><div class="card">' +
        '<div class="toolbar"><input type="search" id="q" placeholder="Cari nama, NIM, judul, pembimbing…">' +
        '<select id="fTahap">' + opt([{ v: '', l: 'Semua tahap' }, { v: '0', l: 'Belum mengisi' }].concat(M.tahap.map(function (s) { return { v: s.no, l: s.no + '. ' + s.nama }; })).concat([{ v: '6', l: 'Selesai' }])) + '</select>' +
        '<select id="fJalur">' + opt([{ v: '', l: 'Semua jalur' }].concat(M.jalur.map(function (j) { return { v: j, l: j }; }))) + '</select>' +
        '<select id="fKons">' + opt([{ v: '', l: 'Semua konsentrasi' }].concat(M.konsentrasi.map(function (j) { return { v: j, l: j }; }))) + '</select>' +
        '<select id="fPenetapan">' + opt([{ v: '', l: 'Semua status penetapan' }, { v: 'belum_plot', l: 'Belum diplot dosen pembimbing (' + nPlot + ')' },
          { v: 'sk_belum_ttd', l: 'SK belum ditandatangani Dekan (' + nSkBelum + ')' }, { v: 'sk_menunggu', l: '— menunggu tanda tangan Dekan (' + nSkMenunggu + ')' },
          { v: 'sk_dikembalikan', l: '— dikembalikan Dekan (' + nSkKembali + ')' }]) + '</select>' +
        durasiFilter() + '<label class="row small" style="gap:6px"><input type="checkbox" id="fPerlu"> Perlu tindak lanjut prodi</label>' +
        '</div><div class="table-wrap" id="tbl"></div></div>';

      var filtered = L;
      var draw = function () {
        var q = $('#q').value.toLowerCase(), ft = $('#fTahap').value, fj = $('#fJalur').value, fk = $('#fKons').value, fp = $('#fPerlu').checked, fd = $('#fDur').value, fpn = $('#fPenetapan').value;
        filtered = L.filter(function (r) {
          return (!q || [r.nama, r.nim, r.judul, r.p1, r.p2].join(' ').toLowerCase().indexOf(q) >= 0) &&
            (!fpn || (fpn === 'belum_plot' && r.id && !r.p1) || (fpn === 'sk_belum_ttd' && r.p1 && (r.ttdSK === 'Menunggu' || r.ttdSK === 'Dikembalikan')) ||
              (fpn === 'sk_menunggu' && r.p1 && r.ttdSK === 'Menunggu') || (fpn === 'sk_dikembalikan' && r.p1 && r.ttdSK === 'Dikembalikan')) &&
            (!ft || String(r.tahapAktif) === ft) && (!fj || r.jalur === fj) && (!fk || r.konsentrasi === fk) && (!fp || r.perluTinjau) &&
            (!fd || (r.id && r.p1 && r.durasi.level === fd));
        }).sort(fd ? urutDurasi : function (a, b) { return (b.perluTinjau - a.perluTinjau); });
        $('#tbl').innerHTML = filtered.length ? studentTable(filtered, false) : '<div class="empty">Tidak ada data.</div>';
      };
      app.oninput = draw; app.onchange = function (e) { if (e.target.type !== 'search') draw(); };
      app.onclick = function (e) {
        if (e.target.closest('#btnCsv')) { exportCsv(filtered); return; }
        var kp = e.target.closest('[data-fpn]');
        if (kp) { $('#fPenetapan').value = kp.dataset.fpn; draw(); $('#fPenetapan').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
        rowClick(e);
      };
      draw();
    });
  }

  function barsDur(list) {
    var cls = ['#1f8a4c', '#e0a100', '#d92d20', '#8f1a10', '#9aa4b1'];
    var max = Math.max.apply(null, list.map(function (x) { return x.v; }).concat([1]));
    return '<div class="bars">' + list.map(function (x, i) {
      return '<div class="bar-row" style="grid-template-columns:230px 1fr 36px"><span>' + esc(x.l) + '</span><div class="bar-track"><div class="bar-fill" style="width:' + (x.v * 100 / max) + '%;background:' + cls[i] + '"></div></div><b>' + x.v + '</b></div>';
    }).join('') + '</div>';
  }

  function bars(list) {
    var max = Math.max.apply(null, list.map(function (x) { return x.v; }).concat([1]));
    return '<div class="bars">' + list.map(function (x) {
      return '<div class="bar-row"><span>' + esc(x.l) + '</span><div class="bar-track"><div class="bar-fill" style="width:' + (x.v * 100 / max) + '%"></div></div><b>' + x.v + '</b></div>';
    }).join('') + '</div>';
  }

  function exportCsv(rows) {
    var head = ['NIM', 'Nama', 'Konsentrasi', 'Angkatan', 'Judul', 'Jalur', 'Pembimbing 1', 'Pembimbing 2', 'Tanggal SK pertama', 'Periode SK', 'Tanggal SK berjalan', 'Lama periode berjalan', 'Total lama sejak SK pertama', 'Kategori lama', 'Tahap', 'Status', 'Progres (%)', 'Status publikasi', 'Jurnal', 'Indeks', 'Aktivitas terakhir'];
    var q = function (v) { v = String(v === null || v === undefined ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
    var lines = [head.map(q).join(',')].concat(rows.map(function (r) {
      var du = r.durasi || { level: 'kosong' };
      return [r.nim, r.nama, r.konsentrasi, r.angkatan, r.judul, r.jalur, r.p1, r.p2,
        du.tgl_sk1 || '', du.periode || '', du.tgl_sk || '', du.level === 'kosong' ? '' : lamaTxt(du), du.level === 'kosong' ? '' : lamaTxt(du.total), r.id && r.p1 ? levelLabel(du.level) : '',
        r.tahapAktif >= 1 && r.tahapAktif <= 5 ? r.tahapAktif + '. ' + stageName(r.tahapAktif) : (r.selesai ? 'Selesai' : '-'),
        (r.statusAktif === 'REVISI' && r.revisiKe ? 'Perlu revisi ke-' + r.revisiKe : (STATUS[r.statusAktif] || r.statusAktif)), r.persen, r.statusPublikasi, r.jurnal, r.indeks, r.aktivitas ? fmt(r.aktivitas) : ''].map(q).join(',');
    }));
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'progres-tesis-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ------------------------------------------------------------ admin: SK pembimbing
  function viewSK() {
    return api('adminRingkasan').then(function (R) {
      var L = normRows(R.mahasiswa).filter(function (r) { return r.id && r.p1; });
      var M = S.meta, ubah = {}, ro = S.user.role !== 'admin';
      var kosong = L.filter(function (r) { return r.durasi.level === 'kosong'; }).length;
      var habis = L.filter(function (r) { return r.durasi.perluPerpanjangan; }).length;
      app.innerHTML = peringatanBackend() + '<div class="page-head"><div><h1>SK pembimbing</h1><p>' + (ro ? 'Pantauan nomor &amp; tanggal SK serta periode SK setiap mahasiswa (masa berlaku ' + M.durasi.ideal + ' bulan untuk SK sejak ' + fmtD(M.durasi.mulaiBaru) + ', ' + M.durasi.lama + ' bulan untuk mahasiswa lama).' : 'Isi nomor &amp; tanggal SK pertama, dan perbarui SK bagi yang melewati ' + M.durasi.ideal + ' bulan.') + ' Riwayat SK tidak pernah ditimpa.</p></div>' +
        (ro ? '<span class="chip nodot s-BELUM">Mode pemantauan</span>' : '<button class="btn primary" id="btnSimpanSK" disabled data-busy="Menyimpan…">Simpan perubahan</button>') + '</div>' +
        '<div class="stats">' + stat(L.length, 'Mahasiswa dengan pembimbing', true) + stat(kosong, 'SK belum diisi') + stat(habis, 'Perlu perpanjangan SK') + '</div>' +
        '<div class="section-title">Daftar</div><div class="card"><div class="toolbar"><input type="search" id="q" placeholder="Cari nama, NIM, pembimbing…">' +
        '<select id="fSK">' + opt([{ v: '', l: 'Semua' }, { v: 'kosong', l: 'SK belum diisi' }, { v: 'habis', l: 'Perlu perpanjangan SK' }, { v: 'merah', l: 'Mendekati batas' }, { v: 'bayar', l: 'Bukti bayar perpanjangan sudah masuk' }, { v: 'ada', l: 'SK sudah diisi' }]) + '</select>' +
        '<span class="small muted" id="infoUbah"></span></div><div class="table-wrap" id="tbl"></div></div>';
      var draw = function () {
        var q = $('#q').value.toLowerCase(), f = $('#fSK').value;
        var rows = L.filter(function (r) {
          var du = r.durasi;
          return (!q || [r.nama, r.nim, r.p1, r.p2].join(' ').toLowerCase().indexOf(q) >= 0) &&
            (!f || (f === 'kosong' && du.level === 'kosong') || (f === 'habis' && du.perluPerpanjangan) || (f === 'merah' && du.level === 'merah') || (f === 'ada' && du.level !== 'kosong') ||
              (f === 'bayar' && du.bayarBerikut && du.bayarBerikut.berkas));
        });
        $('#tbl').innerHTML = rows.length ? '<table class="t"><thead><tr><th>Mahasiswa</th><th>Pembimbing</th><th>Nomor SK pertama</th><th>Tanggal SK pertama</th><th>Periode &amp; lama</th><th></th></tr></thead><tbody>' +
          rows.map(function (r) {
            var du = r.durasi, r0 = (du.riwayat && du.riwayat[0]) || {}, u = ubah[r.id] || {};
            var nPer = du.riwayat ? du.riwayat.length - 1 : 0;
            return '<tr data-tid="' + esc(r.id) + '"><td><b>' + esc(r.nama) + '</b><div class="small muted">' + esc(r.nim) + '</div></td>' +
              '<td class="small">' + esc(r.p1) + '<br><span class="muted">' + esc(r.p2) + '</span></td>' +
              (ro ? '<td class="small">' + esc(r0.nomor_sk || '—') + '</td><td class="small">' + (du.tgl_sk1 ? fmtD(du.tgl_sk1) : '<span class="faint">belum diisi</span>') + '</td>' :
              '<td><input type="text" data-f="no_sk" value="' + esc(u.no_sk !== undefined ? u.no_sk : (r0.nomor_sk || '')) + '" placeholder="mis. 001/Kpts/TA-MTS/D-FT/XII/2026" style="min-width:230px"></td>' +
              '<td><input type="date" data-f="tgl_sk" value="' + esc(u.tgl_sk !== undefined ? u.tgl_sk : (du.tgl_sk1 || '')) + '"></td>') +
              '<td>' + durasiChip(du) + (nPer ? '<div class="small muted" style="margin-top:4px">' + nPer + '× perpanjangan · SK ke-' + du.periode + ' ' + fmtD(du.tgl_sk) + '</div>' : '') +
                (du.masa ? '<div class="small muted">masa SK ' + du.masa + ' bln</div>' : '') +
                (du.bayarBerikut && (du.perluPerpanjangan || du.level === 'merah' || du.bayarBerikut.berkas) ? '<div class="small ' + (du.bayarBerikut.berkas ? 'ok-t' : 'bad-t') + '">Bukti bayar periode ke-' + du.bayarBerikut.ke + ': ' + (du.bayarBerikut.berkas ? '✔ ada' : '✖ belum') + '</div>' : '') + '</td>' +
              '<td style="white-space:nowrap">' + (du.level !== 'kosong' ? '<button class="btn sm" data-sk-pdf="' + esc(r.id) + '" data-ke="' + du.periode + '" data-busy="PDF…" title="Unduh SK ' + (du.periode > 1 ? 'perpanjangan' : 'pembimbing') + ' terbaru">⬇ SK' + (du.periode > 1 ? ' ke-' + du.periode : '') + '</button> ' : '') +
              (!ro && du.level !== 'kosong' && du.bayarBerikut ? '<button class="btn sm' + (du.bayarBerikut.berkas ? (du.perluPerpanjangan ? ' warn' : '') : ' ghost') + '" data-perp="' + esc(r.id) + '" title="' +
                (du.bayarBerikut.berkas ? 'Bukti pembayaran periode ke-' + du.bayarBerikut.ke + ' sudah ada' : 'Bukti pembayaran periode ke-' + du.bayarBerikut.ke + ' belum ada') + '">＋ Perbarui SK' + (du.bayarBerikut.berkas ? ' ✔' : '') + '</button> ' : '') +
              '<a class="btn sm" href="#/tesis/' + esc(r.id) + '">Buka</a></td></tr>';
          }).join('') + '</tbody></table>' : '<div class="empty">Tidak ada data.</div>';
      };
      var tandai = function () {
        var n = Object.keys(ubah).length;
        $('#btnSimpanSK').disabled = !n;
        $('#infoUbah').textContent = n ? n + ' baris diubah, belum disimpan' : '';
      };
      app.oninput = function (e) {
        var tr = e.target.closest('tr[data-tid]');
        if (tr && e.target.dataset.f) {
          var id = tr.dataset.tid; ubah[id] = ubah[id] || {};
          $$('input[data-f]', tr).forEach(function (i) { ubah[id][i.dataset.f] = i.value.trim(); });
          tandai(); return;
        }
        if (e.target.id === 'q') draw();
      };
      app.onchange = function (e) { if (e.target.id === 'fSK') draw(); };
      app.onclick = function (e) {
        var sb = e.target.closest('[data-sk-pdf]');
        if (sb) { unduhSK(sb.dataset.skPdf, Number(sb.dataset.ke), sb); return; }
        var pb = e.target.closest('[data-perp]');
        if (pb) {
          var r = L.filter(function (x) { return x.id === pb.dataset.perp; })[0];
          perpanjangModalX(r.nama, r.durasi, r.id, function () { router(); });
          return;
        }
        if (e.target.closest('#btnSimpanSK')) {
          var items = Object.keys(ubah).map(function (id) {
            var tr = $('tr[data-tid="' + id + '"]'), base = L.filter(function (x) { return x.id === id; })[0];
            var r0 = (base.durasi.riwayat && base.durasi.riwayat[0]) || {};
            return { tesis_id: id, no_sk: ubah[id].no_sk !== undefined ? ubah[id].no_sk : (r0.nomor_sk || ''), tgl_sk: ubah[id].tgl_sk !== undefined ? ubah[id].tgl_sk : (base.durasi.tgl_sk1 || '') };
          });
          busy($('#btnSimpanSK'), function () {
            return api('adminSimpanSK', { items: items }).then(function (res) {
              toast(res.diubah + ' SK disimpan.' + (res.salah.length ? '\nPerlu dicek:\n• ' + res.salah.join('\n• ') : ''), res.salah.length ? 'err' : 'ok');
              router();
            });
          });
        }
      };
      draw();
    });
  }

  // ------------------------------------------------------------ admin: pengguna
  function viewUsers(mode) {
    return api('adminRingkasan').then(function (R) {
      var U = R.users;
      var punyaTesis = {}; (R.mahasiswa || []).forEach(function (m) { if (m.id) punyaTesis[m.mhs_id] = true; });
      var isPending = function (u) { return u.role === 'mahasiswa' && !u.aktif && !punyaTesis[u.id]; };
      var nPending = U.filter(isPending).length;
      var nNoMail = U.filter(function (u) { return u.role === 'dosen' && u.aktif && !u.email; }).length;
      app.innerHTML = (nPending ? '<div class="alert warn" style="margin-bottom:16px"><b>' + nPending + ' pendaftar mahasiswa menunggu verifikasi.</b> Cocokkan NIM & nama dengan data SIKAP, lalu klik <b>✓ Verifikasi</b> atau <b>Tolak</b>. Mahasiswa menerima email setelah diverifikasi.</div>' : '') +
        '<div class="page-head"><div><h1>Pengguna</h1><p>Kelola akun dosen, admin, dan mahasiswa. Akun dosen hanya dapat dibuat di sini.</p></div>' +
        '<button class="btn primary" id="btnAdd">+ Tambah pengguna</button></div>' +
        '<div class="card"><div class="toolbar"><input type="search" id="q" placeholder="Cari nama, username, email…">' +
        '<select id="fRole">' + opt([{ v: '', l: 'Semua peran' }, { v: 'dosen', l: 'Dosen' }, { v: 'mahasiswa', l: 'Mahasiswa' }, { v: 'admin', l: 'Admin' }, { v: 'pimpinan', l: 'Pimpinan' }, { v: 'pejabat', l: 'Pejabat' }], mode === 'tanpa-email' ? 'dosen' : '') + '</select>' +
        '<select id="fAktif">' + opt([{ v: '', l: 'Semua status' }, { v: 'p', l: 'Menunggu verifikasi (' + nPending + ')' }, { v: '1', l: 'Aktif' }, { v: '0', l: 'Nonaktif' }], mode === 'verifikasi' ? 'p' : '') + '</select>' +
        '<label class="row small" style="gap:6px"><input type="checkbox" id="fNoMail"' + (mode === 'tanpa-email' ? ' checked' : '') + '> Tanpa email' + (nNoMail ? ' (' + nNoMail + ' dosen)' : '') + '</label></div>' +
        '<div class="table-wrap" id="tbl"></div></div>';
      var draw = function () {
        var q = $('#q').value.toLowerCase(), fr = $('#fRole').value, fa = $('#fAktif').value, fm = $('#fNoMail').checked;
        var rows = U.filter(function (u) {
          return (!q || [u.nama, u.username, u.email].join(' ').toLowerCase().indexOf(q) >= 0) && (!fr || u.role === fr) &&
            (!fa || (fa === 'p' ? isPending(u) : fa === '1' ? !!u.aktif : !u.aktif && !isPending(u))) && (!fm || !u.email);
        }).sort(function (a, b) { return (isPending(b) - isPending(a)) || (a.role + a.nama).localeCompare(b.role + b.nama); });
        $('#tbl').innerHTML = rows.length ? '<table class="t"><thead><tr><th>Nama</th><th>Username / NIM</th><th>Peran</th><th>Email / HP</th><th>Status</th><th></th></tr></thead><tbody>' +
          rows.map(function (u) {
            return '<tr><td><b>' + esc(u.nama) + '</b>' + (u.konsentrasi ? '<div class="small muted">' + esc(u.konsentrasi) + (u.angkatan ? ' · ' + esc(u.angkatan) : '') + '</div>' : '') + '</td>' +
              '<td>' + esc(u.username) + '</td><td><span class="role-chip ' + esc(u.role) + '">' + esc(u.role) + '</span></td>' +
              '<td class="small">' + esc(u.email || '-') + '<br><span class="muted">' + esc(u.hp || '') + '</span></td>' +
              '<td>' + (u.aktif ? '<span class="chip s-SELESAI">Aktif</span>' : isPending(u) ? '<span class="chip s-MENUNGGU">Menunggu verifikasi</span>' +
                (u.dibuat ? '<div class="small faint" style="margin-top:3px">daftar ' + fmt(u.dibuat) + '</div>' : '') : '<span class="chip s-BELUM">Nonaktif</span>') + '</td>' +
              '<td style="white-space:nowrap">' + (isPending(u) ? '<button class="btn sm ok" data-verif="' + esc(u.id) + '" data-busy="…">✓ Verifikasi</button> <button class="btn sm warn" data-tolak="' + esc(u.id) + '" data-busy="…">Tolak</button> ' : '') +
              '<button class="btn sm" data-edit="' + esc(u.id) + '">Ubah</button> <button class="btn sm" data-reset="' + esc(u.id) + '">Reset password</button>' +
              (u.role === 'dosen' ? ' <button class="btn sm warn" data-hapus-dosen="' + esc(u.id) + '" data-busy="…">Hapus</button>' : '') + '</td></tr>';
          }).join('') + '</tbody></table>' : '<div class="empty">Tidak ada data.</div>';
      };
      app.oninput = draw; app.onchange = function (e) { if (e.target.type !== 'search') draw(); };
      app.onclick = function (e) {
        if (e.target.closest('#btnAdd')) userModal(null);
        var ed = e.target.closest('[data-edit]'); if (ed) userModal(U.filter(function (u) { return u.id === ed.dataset.edit; })[0]);
        var rs = e.target.closest('[data-reset]'); if (rs) resetModal(U.filter(function (u) { return u.id === rs.dataset.reset; })[0]);
        var vf = e.target.closest('[data-verif]');
        if (vf) {
          var uv = U.filter(function (u) { return u.id === vf.dataset.verif; })[0];
          busy(vf, function () {
            return api('adminSimpanUser', { id: uv.id, username: uv.username, nama: uv.nama, email: uv.email, hp: uv.hp, role: 'mahasiswa', konsentrasi: uv.konsentrasi, angkatan: uv.angkatan, aktif: true })
              .then(function () { toast(uv.nama + ' diverifikasi' + (uv.email ? '; email pemberitahuan dikirim.' : '.'), 'ok'); router(); });
          });
        }
        var hd = e.target.closest('[data-hapus-dosen]');
        if (hd) {
          var ud = U.filter(function (u) { return u.id === hd.dataset.hapusDosen; })[0];
          if (!confirm('Hapus akun dosen ' + ud.nama + '?\n\nTidak bisa dihapus bila masih menjadi pembimbing. Usulan pembimbing yang merujuk dosen ini akan dikosongkan. Untuk sementara, Anda juga bisa menonaktifkan akun lewat "Ubah".')) return;
          busy(hd, function () { return api('adminHapusDosen', { id: ud.id }).then(function () { toast('Akun ' + ud.nama + ' dihapus.', 'ok'); router(); }); });
        }
        var tl = e.target.closest('[data-tolak]');
        if (tl) {
          var ut = U.filter(function (u) { return u.id === tl.dataset.tolak; })[0];
          if (!confirm('Tolak dan hapus pendaftaran ' + ut.nama + ' (' + ut.username + ')?')) return;
          busy(tl, function () { return api('adminHapusPendaftar', { id: ut.id }).then(function () { toast('Pendaftaran ' + ut.nama + ' ditolak dan dihapus.', 'ok'); router(); }); });
        }
      };
      draw();
    });
  }

  function modal(html, onSubmit) {
    var m = $('#modal');
    m.classList.remove('lebar');
    m.innerHTML = '<div class="card box">' + html + '</div>';
    m.hidden = false;
    var close = function () { m.hidden = true; m.innerHTML = ''; };
    m.onclick = function (e) {
      if (e.target === m || e.target.closest('[data-close]')) { close(); return; }
      var b = e.target.closest('[data-ubah-un]');
      if (b) { var i = $('input[name=username]', m); i.readOnly = false; i.style.background = ''; i.focus(); i.select(); b.remove(); }
    };
    var f = $('form', m);
    if (f) { f.setAttribute('autocomplete', 'off'); }
    if (f) f.onsubmit = function (e) {
      e.preventDefault();
      busy($('button[type=submit]', f), function () { return onSubmit(formData(f)).then(close); });
    };
    var first = $('input,select', m); if (first) first.focus();
  }

  function userModal(u) {
    var M = S.meta, isNew = !u; u = u || { role: 'dosen', aktif: true };
    modal('<h3>' + (isNew ? 'Tambah pengguna' : 'Ubah pengguna') + '</h3><form>' +
      '<div class="grid2"><div class="field"><label class="f">Peran</label><select name="role">' + opt([{ v: 'dosen', l: 'Dosen' }, { v: 'mahasiswa', l: 'Mahasiswa' }, { v: 'admin', l: 'Admin prodi' }, { v: 'pimpinan', l: 'Pimpinan (Dekan/Wadek/Kaprodi) — hanya memantau' }, { v: 'pejabat', l: 'Pejabat penandatangan SK & BA (tanda tangan elektronik)' }], u.role) + '</select></div>' +
      '<div class="field"><label class="f">Username / NIM / NIDN' + (isNew ? '' : ' <button type="button" class="btn link small" data-ubah-un style="margin-left:6px">ubah</button>') + '</label>' +
      '<input type="text" name="username" value="' + esc(u.username || '') + '" required autocomplete="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore' + (isNew ? '' : ' readonly style="background:#f4f6f9"') + '>' +
      (isNew ? '' : '<div class="hint">Terkunci agar tidak berubah tanpa sengaja.</div>') + '</div></div>' +
      '<div class="field"><label class="f">Nama lengkap (dengan gelar)</label><input type="text" name="nama" value="' + esc(u.nama || '') + '" required></div>' +
      '<div class="grid2"><div class="field"><label class="f">Email</label><input type="email" name="email" value="' + esc(u.email || '') + '" autocomplete="off" data-lpignore="true" data-1p-ignore><div class="hint">Untuk notifikasi email.</div></div>' +
      '<div class="field"><label class="f">No. HP</label><input type="text" name="hp" value="' + esc(u.hp || '') + '"></div></div>' +
      '<div class="grid2"><div class="field"><label class="f">Konsentrasi</label><select name="konsentrasi">' + opt(M.konsentrasi, u.konsentrasi, '—') + '</select></div>' +
      '<div class="field"><label class="f">Angkatan (mahasiswa)</label><input type="text" name="angkatan" value="' + esc(u.angkatan || '') + '"></div></div>' +
      '<div class="field" data-fj="akademik"' + (u.role === 'pejabat' ? ' hidden' : '') + '><label class="f">Jabatan akademik (dosen)</label><select name="jabatan">' + opt(M.jabatanAkademik || [], u.role === 'pejabat' ? '' : (u.jabatan || ''), '—') + '</select>' +
      '<div class="hint">Dicetak pada Berita Acara Sidang Tesis (susunan tim penguji).</div></div>' +
      '<div class="field" data-fj="pejabat"' + (u.role === 'pejabat' ? '' : ' hidden') + '><label class="f">Jabatan penandatangan</label><input type="text" name="jabatan_ttd" maxlength="80" value="' + esc(u.role === 'pejabat' ? (u.jabatan || 'Dekan') : 'Dekan') + '">' +
      '<div class="hint">Dicetak di atas nama pada SK dan Berita Acara, mis. "Dekan". Pejabat menandatangani dengan konfirmasi password; dokumen memuat kode QR verifikasi.</div></div>' +
      (isNew ? '<div class="field"><label class="f">Password awal</label><input type="text" name="password" minlength="8" required autocomplete="new-password" data-lpignore="true" data-1p-ignore><div class="hint">Minimal 8 karakter. Sampaikan ke pengguna dan minta diganti setelah login.</div></div>' : '') +
      '<label class="row small" style="gap:8px;margin-bottom:16px"><input type="checkbox" name="aktif"' + (u.aktif ? ' checked' : '') + '> Akun aktif</label>' +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Menyimpan…">Simpan</button></div></form>',
      function (d) {
        d.id = u.id || '';
        if (d.role === 'pejabat') d.jabatan = d.jabatan_ttd || 'Dekan';
        delete d.jabatan_ttd;
        if (!isNew && d.username !== u.username &&
            !confirm('Username akan diubah dari "' + u.username + '" menjadi "' + d.username + '". Pengguna harus login dengan username baru. Lanjutkan?'))
          return Promise.reject(new Error('Perubahan dibatalkan.'));
        return api('adminSimpanUser', d).then(function () { toast('Pengguna disimpan.', 'ok'); router(); });
      });
    var selRole = $('#modal select[name=role]');
    if (selRole) selRole.onchange = function () {
      var pj = selRole.value === 'pejabat';
      $('#modal [data-fj="akademik"]').hidden = pj; $('#modal [data-fj="pejabat"]').hidden = !pj;
    };
  }

  function resetModal(u) {
    modal('<h3>Reset password</h3><p class="muted small">Untuk <b>' + esc(u.nama) + '</b> (' + esc(u.username) + ').</p><form>' +
      '<div class="field"><label class="f">Password baru</label><input type="text" name="password" minlength="8" required autocomplete="new-password" data-lpignore="true" data-1p-ignore></div>' +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Menyimpan…">Reset</button></div></form>',
      function (d) { return api('adminResetPassword', { id: u.id, password: d.password }).then(function () { toast('Password direset. Sampaikan ke pengguna.', 'ok'); }); });
  }


  // ------------------------------------------------------------ tanda tangan elektronik (pejabat & admin)
  function pdfDokumen(x) {
    // x: {jenis, tesis_id, ref} → Promise<{d, doc, nama}>
    var aksi = x.jenis === 'SK' ? api('dataSK', { tesis_id: x.tesis_id, ke: Number(x.ref) }) : api('dataBA', { tesis_id: x.tesis_id, ujian_id: x.ref });
    return Promise.all([aksi, siapkanPustakaSK()]).then(function (r) {
      var d = r[0], P = window.SKPDF;
      return { d: d, doc: window.pdfMake.createPdf(x.jenis === 'SK' ? P.docSK(d) : P.docBA(d)), nama: x.jenis === 'SK' ? P.namaBerkas(d) : P.namaBerkasBA(d) };
    });
  }
  function pratinjauTTD(x, btn) {
    return busy(btn, function () {
      return pdfDokumen(x).then(function (p) {
        return new Promise(function (ok, gagal) { var r = p.doc.getBlob(function (b) { ok(b); }); if (r && r.then) r.then(ok, gagal); }).then(function (blob) {
          var url = URL.createObjectURL(blob);
          modal('<h3>' + esc(x.label) + '</h3><p class="small muted" style="margin-top:-4px">' + esc(x.nama) + ' (' + esc(x.nim) + ') · No. ' + esc(x.nomor) + '</p>' +
            '<iframe class="ttd-pdf" src="' + url + '#view=FitH" title="Pratinjau PDF"></iframe>' +
            '<div class="row" style="justify-content:flex-end;margin-top:10px"><a class="btn" href="' + url + '" download="' + esc(p.nama) + '">⬇ Unduh PDF</a>' +
            '<a class="btn" href="#/tesis/' + esc(x.tesis_id) + '" data-close>Halaman mahasiswa</a><button type="button" class="btn primary" data-close>Tutup</button></div>');
          $('#modal').classList.add('lebar');
        });
      });
    });
  }
  /** Setelah ditandatangani: buat PDF bertanda tangan dan simpan salinannya ke Drive (SIMTESIS/SK Pembimbing, /Berita Acara). */
  function arsipkanTTD(list) {
    var i = 0, jalan = function () {
      if (i >= list.length) return Promise.resolve();
      var x = list[i++];
      return pdfDokumen(x).then(function (p) {
        return p.doc.getBase64().then(function (b64) {
          return api(x.jenis === 'SK' ? 'arsipSK' : 'arsipBA', x.jenis === 'SK' ? { tesis_id: x.tesis_id, ke: Number(x.ref), base64: b64 } : { tesis_id: x.tesis_id, ujian_id: x.ref, base64: b64 });
        });
      }).catch(function () { }).then(jalan);
    };
    return jalan();
  }
  function viewTTD() {
    var isPj = S.user.role === 'pejabat', tab = S.ttdTab || 'Menunggu';
    return api('daftarTTD', { status: tab }).then(function (R) {
      var tabs = [['Menunggu', 'Menunggu'], ['Ditandatangani', 'Ditandatangani'], ['Dikembalikan', 'Dikembalikan'], ['semua', 'Semua']];
      var pj = (R.penandatangan || []).map(function (p) { return esc(p.nama) + ' (' + esc(p.jabatan) + ')'; }).join(', ');
      var bisaPilih = isPj && tab === 'Menunggu' && R.daftar.length;
      var h = '<div class="page-head"><div><h1>Tanda Tangan Elektronik</h1><p>' + (isPj ? 'SK Pembimbing Tesis dan Berita Acara Sidang Tesis yang menunggu tanda tangan Bapak/Ibu.' :
        'Status tanda tangan elektronik SK Pembimbing dan Berita Acara oleh pejabat penandatangan.') + '</p></div></div>';
      if (!isPj) h += pj ? '<div class="alert info" style="margin-bottom:14px">Pejabat penandatangan aktif: <b>' + pj + '</b>.</div>' :
        '<div class="alert warn" style="margin-bottom:14px"><b>Belum ada akun pejabat penandatangan.</b> Buat di menu Pengguna dengan peran <b>Pejabat penandatangan</b>. Selama belum ada, SK dan Berita Acara dicetak untuk ditandatangani basah seperti biasa.</div>';
      if (isPj && !S.user.punyaSpesimen) h += '<div class="alert info" style="margin-bottom:14px">Spesimen tanda tangan belum diunggah (opsional). Tanpa spesimen, dokumen memuat kode QR dan keterangan tanda tangan elektronik saja. <a href="#/akun">Unggah di menu Akun</a>.</div>';
      h += '<div class="ttd-tabs">' + tabs.map(function (t) {
        var n = t[0] === 'semua' ? '' : ' <span class="n">' + (R.jumlah[t[0]] || 0) + '</span>';
        return '<button class="ttd-tab' + (tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '">' + t[1] + n + '</button>';
      }).join('') + '</div>';
      if (!R.daftar.length) {
        h += '<div class="card pad empty-ttd">' + (tab === 'Menunggu' ? '✔ Tidak ada dokumen yang menunggu tanda tangan.' : 'Belum ada dokumen.') + '</div>';
      } else {
        if (bisaPilih) h += '<div class="ttd-bar"><label class="row small" style="gap:8px"><input type="checkbox" id="ttdSemua"> Pilih semua</label><span class="grow"></span>' +
          '<button class="btn primary" id="btnTtd" disabled>✍ Tandatangani <span id="ttdN">0</span> dokumen</button></div>';
        h += '<div class="ttd-list">' + R.daftar.map(function (x) {
          var st = x.status === 'Ditandatangani' ? '<span class="ttd-chip ttd-ok">✔ ' + esc(x.pejabat) + ' · ' + fmt(x.waktu_ttd) + '</span>' :
            x.status === 'Dikembalikan' ? '<span class="ttd-chip ttd-bad">↩ Dikembalikan</span>' : '<span class="ttd-chip ttd-wait">✍ Menunggu sejak ' + fmt(x.diajukan) + '</span>';
          return '<div class="ttd-item" data-id="' + esc(x.id) + '">' +
            (bisaPilih ? '<input type="checkbox" class="ttd-cb" value="' + esc(x.id) + '" aria-label="Pilih">' : '') +
            '<div class="ttd-body"><div class="ttd-title"><span class="ttd-jenis ' + (x.jenis === 'SK' ? 'sk' : 'ba') + '">' + (x.jenis === 'SK' ? 'SK' : 'BA') + '</span><b>' + esc(x.label) + '</b> <span class="muted small">No. ' + esc(x.nomor) + '</span></div>' +
            '<div class="small">' + esc(x.nama) + ' · ' + esc(x.nim) + (x.jenis === 'BA' && x.hasil ? ' · Hasil ujian <b>' + esc(String(x.hasil).toUpperCase()) + '</b>' : '') + ' · tanggal ' + fmtD(x.tanggal) + '</div>' +
            (x.judul ? '<div class="small muted ttd-judul">' + esc(x.judul) + '</div>' : '') +
            (x.dosen ? '<div class="ttd-dosen">' + x.dosen.map(function (y) {
              return '<div><span class="peran">' + esc(y.peran) + '</span><b>' + esc(y.nama) + '</b><span class="beban" title="Termasuk mahasiswa ini. Total sebagai P1/P2: ' + y.p1 + '/' + y.p2 + '">' +
                'membimbing ' + y.ongoing + ' mhs aktif (P1 ' + y.ongoing1 + ' · P2 ' + y.ongoing2 + ')</span></div>';
            }).join('') + '</div>' : '') +
            '<div class="row" style="gap:8px;margin-top:6px;flex-wrap:wrap">' + st + (x.status === 'Dikembalikan' && x.catatan ? '<span class="small ttd-cat">Catatan: ' + esc(x.catatan) + '</span>' : '') + '</div></div>' +
            '<div class="ttd-act"><button class="btn sm" data-lihat="' + esc(x.id) + '" data-busy="Menyiapkan…">👁 Pratinjau</button>' +
            (isPj && x.status === 'Menunggu' ? '<button class="btn sm ghost" data-kembali="' + esc(x.id) + '">↩ ' + (x.jenis === 'SK' ? 'Tolak / minta perbaikan' : 'Kembalikan') + '</button>' : '') +
            (x.kode ? '<a class="btn sm ghost" href="#/verifikasi/' + esc(x.kode) + '">Verifikasi</a>' : '') + '</div></div>';
        }).join('') + '</div>';
      }
      app.innerHTML = h;
      var cari = function (id) { return R.daftar.filter(function (x) { return x.id === id; })[0]; };
      var hitung = function () {
        var n = $$('.ttd-cb:checked').length, b = $('#btnTtd');
        if (b) { b.disabled = !n; $('#ttdN').textContent = n; }
      };
      app.onchange = function (e) {
        if (e.target.id === 'ttdSemua') $$('.ttd-cb').forEach(function (c) { c.checked = e.target.checked; });
        hitung();
      };
      app.onclick = function (e) {
        var el = e.target.closest('[data-tab],[data-lihat],[data-kembali],#btnTtd');
        if (!el) return;
        if (el.dataset.tab) { S.ttdTab = el.dataset.tab; router(); return; }
        if (el.dataset.lihat) { pratinjauTTD(cari(el.dataset.lihat), el); return; }
        if (el.dataset.kembali) {
          var x = cari(el.dataset.kembali);
          var sk = x.jenis === 'SK' && x.dosen;
          modal('<h3>' + (sk ? 'Tolak penetapan & minta perbaikan' : 'Kembalikan ke program studi') + '</h3><p class="small muted" style="margin-top:-4px">' + esc(x.label) + ' No. ' + esc(x.nomor) + ' · ' + esc(x.nama) + '</p><form>' +
            (sk ? '<div class="field"><label class="f">Dosen yang perlu diganti / ditinjau</label>' + x.dosen.map(function (y) {
              return '<label class="cek-item"><input type="checkbox" name="d_' + y.kunci + '"> <span><b>' + esc(y.peran) + '</b>: ' + esc(y.nama) + ' <span class="small muted">— ' + y.ongoing + ' mahasiswa aktif</span></span></label>';
            }).join('') + '</div>' +
              '<div class="field"><label class="f">Alasan</label>' + (R.alasanTolak || []).map(function (a, i) {
                return '<label class="cek-item"><input type="checkbox" name="a_' + i + '"> <span>' + esc(a) + '</span></label>';
              }).join('') + '</div>' : '') +
            '<div class="field"><label class="f">' + (sk ? 'Catatan tambahan (opsional bila alasan dipilih)' : 'Alasan / catatan untuk admin prodi') + '</label><textarea name="catatan" rows="3" maxlength="1000"' + (sk ? '' : ' required') + '></textarea></div>' +
            '<p class="small muted">Dokumen dikembalikan ke admin prodi tanpa tanda tangan. ' + (sk ? 'Setelah prodi memperbaiki penetapan, SK otomatis diajukan kembali kepada Bapak/Ibu.' : '') + '</p>' +
            '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Mengirim…">' + (sk ? 'Tolak & kembalikan' : 'Kembalikan') + '</button></div></form>',
            function (d) {
              var dosen = sk ? x.dosen.filter(function (y) { return d['d_' + y.kunci]; }).map(function (y) { return y.kunci; }) : [];
              var alasan = sk ? (R.alasanTolak || []).filter(function (a, i) { return d['a_' + i]; }) : [];
              if (!alasan.length && !String(d.catatan || '').trim()) return Promise.reject(new Error('Pilih alasan atau tuliskan catatan untuk program studi.'));
              return api('kembalikanTTD', { id: x.id, dosen: dosen, alasan: alasan, catatan: d.catatan }).then(function () { toast('Dokumen dikembalikan ke program studi untuk diperbaiki.', 'ok'); router(); });
            });
          return;
        }
        if (el.id === 'btnTtd') {
          var ids = $$('.ttd-cb:checked').map(function (c) { return c.value; }), dok = ids.map(cari);
          modal('<h3>Tandatangani ' + ids.length + ' dokumen</h3><div class="ttd-konfirm">' + dok.map(function (x) {
            return '<div>• ' + esc(x.label) + ' No. ' + esc(x.nomor) + ' — ' + esc(x.nama) + ' (' + esc(x.nim) + ')</div>';
          }).join('') + '</div>' +
            '<p class="small">Dengan memasukkan password, saya, <b>' + esc(S.user.nama) + '</b> (' + esc(S.user.jabatan || 'Pejabat') + '), menyetujui dan menandatangani secara elektronik dokumen di atas. Setiap dokumen akan memuat kode QR untuk verifikasi keaslian.</p>' +
            '<form><div class="field"><label class="f">Password akun SIMTESIS</label><input type="password" name="password" required autocomplete="current-password"></div>' +
            '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Menandatangani…">✍ Tandatangani</button></div></form>',
            function (d) {
              return api('tandatangani', { ids: ids, password: d.password }).then(function (r) {
                if (r.berhasil.length) toast(r.berhasil.length + ' dokumen ditandatangani. Menyimpan salinan PDF ke Google Drive…', 'ok');
                if (r.gagal.length) setTimeout(function () { alert('Sebagian dokumen tidak ditandatangani:\n• ' + r.gagal.join('\n• ')); }, 50);
                arsipkanTTD(r.berhasil).then(function () { if (r.berhasil.length) toast('Salinan PDF bertanda tangan tersimpan di Google Drive.', 'ok'); });
                router();
              });
            });
          return;
        }
      };
    });
  }

  /** Tautan unduh dari email: #/unduh/SK/<tesis>/<ke> atau #/unduh/BA/<tesis>/<id ujian> → PDF langsung terunduh. */
  function viewUnduh(jenis, tid, ref) {
    var x = { jenis: jenis, tesis_id: tid, ref: ref };
    app.innerHTML = '<div class="card pad unduh-card"><div class="spinner"></div><p>Menyiapkan PDF…</p></div>';
    return pdfDokumen(x).then(function (p) {
      var unduh = function () { p.doc.download(p.nama); };
      var lbl = jenis === 'SK' ? 'SK Pembimbing Tesis' + (p.d.perpanjangan ? ' (Perpanjangan)' : '') : 'Berita Acara Sidang Tesis';
      app.innerHTML = '<div class="card pad unduh-card"><div class="unduh-ic">📄</div><h2>' + esc(lbl) + '</h2>' +
        '<p>' + esc(p.d.nama) + ' (' + esc(p.d.nim) + ') · No. ' + esc(p.d.nomor) + '</p>' +
        (p.d.ttd ? '<p><span class="ttd-chip ttd-ok">✔ Ditandatangani ' + esc(p.d.ttd.nama) + '</span></p>' : p.d.statusTtd ? '<p><span class="ttd-chip ttd-wait">DRAF — belum ditandatangani</span></p>' : '') +
        '<p class="small muted">Unduhan dimulai otomatis. Bila tidak, klik tombol di bawah.</p>' +
        '<div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap"><button class="btn primary" id="btnUnduhLagi">⬇ Unduh PDF</button><a class="btn" href="' + (S.user.role === 'mahasiswa' ? '#/' : '#/tesis/' + esc(tid)) + '">Buka halaman tesis</a></div></div>';
      $('#btnUnduhLagi').onclick = unduh;
      unduh();
    }).catch(function (e) {
      app.innerHTML = '<div class="card pad unduh-card"><div class="unduh-ic">⚠️</div><h2>Dokumen belum dapat diunduh</h2><p>' + esc(e.message) + '</p>' +
        '<p><a class="btn" href="#/">Kembali ke SIMTESIS</a></p></div>';
    });
  }
  /** Halaman verifikasi keaslian dokumen (dari kode QR) — terbuka tanpa login. */
  function viewVerifikasi(kode) {
    return api('verifikasi', { kode: kode }).then(function (v) {
      var baris = function (k, isi) { return isi ? '<tr><th>' + k + '</th><td>' + isi + '</td></tr>' : ''; };
      var h = '<div class="verif-wrap"><div class="verif-brand"><span class="ic">🎓</span><div><b>SIMTESIS</b><small>' + esc(v.prodi || 'Magister Teknik Sipil — Universitas Janabadra') + '</small></div></div>';
      if (!v.ada) {
        h += '<div class="verif-card"><div class="verif-st bad"><span>✖</span><div><b>Dokumen tidak ditemukan</b><small>Kode verifikasi ' + esc(kode) + ' tidak terdaftar di SIMTESIS.</small></div></div>' +
          '<p class="small muted">Pastikan kode QR dipindai dari dokumen asli. Bila ragu, hubungi program studi Magister Teknik Sipil Universitas Janabadra.</p></div>';
      } else {
        h += '<div class="verif-card"><div class="verif-st ' + (v.berlaku ? 'ok' : 'bad') + '"><span>' + (v.berlaku ? '✔' : '✖') + '</span><div><b>' + (v.berlaku ? 'Dokumen sah dan berlaku' : 'Dokumen tidak berlaku') + '</b><small>' +
          (v.berlaku ? 'Ditandatangani secara elektronik melalui SIMTESIS.' : esc(v.keterangan || '')) + '</small></div></div>' +
          '<table class="verif-tbl">' + baris('Dokumen', esc(v.label)) + baris('Nomor', esc(v.nomor)) + baris('Tanggal', fmtD(v.tanggal)) +
          baris('Mahasiswa', esc(v.nama) + ' (' + esc(v.nim) + ')') + baris('Judul tesis', esc(v.judul)) +
          (v.jenis === 'SK' ? baris('Pembimbing Utama', esc(v.p1)) + baris('Pembimbing Pendamping', esc(v.p2)) + baris('Penguji', esc(v.penguji)) :
            baris('Hasil ujian', '<b>' + esc(String(v.hasil || '').toUpperCase()) + '</b>' + (v.nilai ? ', nilai ' + esc(v.nilai) : ''))) +
          baris('Ditandatangani oleh', esc(v.penandatangan) + (v.jabatan ? ' — ' + esc(v.jabatan) : '')) + baris('Waktu tanda tangan', fmt(v.waktu_ttd)) +
          baris('Kode verifikasi', '<code>' + esc(kode.toUpperCase()) + '</code>') + '</table>' +
          '<p class="small muted">Cocokkan data di atas dengan dokumen yang Anda terima. Tanda tangan elektronik ini dibuat melalui sistem SIMTESIS dengan konfirmasi password pejabat (tanpa sertifikat elektronik PSrE).</p></div>';
      }
      app.innerHTML = h + '<p class="center small" style="margin-top:14px"><a href="#/">' + (S.token ? 'Kembali ke SIMTESIS' : 'Masuk ke SIMTESIS') + '</a></p></div>';
    });
  }

  // ---------- spesimen tanda tangan pejabat (PNG transparan, diperkecil di browser)
  function tampilSpesimen(x) {
    var p = $('#spesPrev'); if (!p) return;
    p.innerHTML = x ? '<img src="' + x + '" alt="Spesimen tanda tangan">' : '<span class="small muted">Belum ada spesimen.</span>';
    var h = $('#spesHapus'); if (h) h.hidden = !x;
  }
  function muatSpesimen() { api('spesimenSaya').then(function (r) { tampilSpesimen(r.spesimen); }).catch(function () { tampilSpesimen(''); }); }
  function olahSpesimen(file) {
    return new Promise(function (ok, gagal) {
      if (!/^image\/(png|jpeg)$/.test(file.type)) { gagal(new Error('Gunakan gambar PNG atau JPG.')); return; }
      var img = new Image(), url = URL.createObjectURL(file);
      img.onerror = function () { gagal(new Error('Gambar tidak dapat dibaca.')); };
      img.onload = function () {
        URL.revokeObjectURL(url);
        var buat = function (maxW, maxH) {
          var k = Math.min(1, maxW / img.width, maxH / img.height), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k));
          var c = document.createElement('canvas'); c.width = w; c.height = h;
          var g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
          var px = g.getImageData(0, 0, w, h), a = px.data, minX = w, minY = h, maxX = -1, maxY = -1;
          for (var i = 0; i < a.length; i += 4) {            // latar terang → transparan; tinta dipertahankan
            var terang = (a[i] + a[i + 1] + a[i + 2]) / 3;
            if (terang > 200 || a[i + 3] < 20) a[i + 3] = 0;
            else { a[i + 3] = Math.min(255, Math.round((215 - terang) * 2.2)); var x = (i / 4) % w, y = Math.floor(i / 4 / w); if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
          }
          if (maxX < 0) return '';
          g.putImageData(px, 0, 0);
          var pad = 4, cw = Math.min(w, maxX - minX + 1 + 2 * pad), ch = Math.min(h, maxY - minY + 1 + 2 * pad);   // pangkas ruang kosong
          var c2 = document.createElement('canvas'); c2.width = cw; c2.height = ch;
          c2.getContext('2d').drawImage(c, Math.max(0, minX - pad), Math.max(0, minY - pad), cw, ch, 0, 0, cw, ch);
          return c2.toDataURL('image/png');
        };
        var ukuran = [[600, 240], [450, 180], [340, 136], [260, 104]], hasil = '';
        for (var j = 0; j < ukuran.length; j++) { hasil = buat(ukuran[j][0], ukuran[j][1]); if (!hasil || hasil.length <= 38000) break; }
        if (!hasil) gagal(new Error('Tanda tangan tidak terdeteksi. Gunakan tinta gelap di atas kertas putih.'));
        else if (hasil.length > 38000) gagal(new Error('Gambar terlalu rumit. Gunakan foto tanda tangan yang lebih bersih.'));
        else ok(hasil);
      };
      img.src = url;
    });
  }
  // ------------------------------------------------------------ akun
  function viewAkun() {
    var u = S.user, M = S.meta;
    app.innerHTML = '<div class="page-head"><div><h1>Akun saya</h1><p>Perbarui profil dan password.</p></div></div>' +
      '<div class="grid2" style="gap:16px;align-items:start">' +
      '<form class="card pad" id="fProf"><h3 style="font-size:16px;margin-bottom:14px">Profil</h3>' +
      '<div class="field"><label class="f">Username / NIM</label><input type="text" value="' + esc(u.username) + '" disabled></div>' +
      '<div class="field"><label class="f">Nama lengkap</label><input type="text" name="nama" value="' + esc(u.nama) + '" required></div>' +
      '<div class="grid2"><div class="field"><label class="f">Email</label><input type="email" name="email" value="' + esc(u.email || '') + '"></div>' +
      '<div class="field"><label class="f">No. HP</label><input type="text" name="hp" value="' + esc(u.hp || '') + '"></div></div>' +
      (u.role === 'mahasiswa' ? '<div class="grid2"><div class="field"><label class="f">Konsentrasi</label><select name="konsentrasi">' + opt(M.konsentrasi, u.konsentrasi, '—') + '</select></div>' +
        '<div class="field"><label class="f">Angkatan</label><input type="text" name="angkatan" value="' + esc(u.angkatan || '') + '"></div></div>' : '') +
      (u.role === 'dosen' ? '<div class="field"><label class="f">Jabatan akademik</label><select name="jabatan">' + opt(M.jabatanAkademik || [], u.jabatan || '', '—') + '</select>' +
        '<div class="hint">Dicetak pada Berita Acara Sidang Tesis.</div></div>' : '') +
      (u.role === 'pejabat' ? '<div class="field"><label class="f">Jabatan penandatangan</label><input type="text" name="jabatan" maxlength="80" value="' + esc(u.jabatan || 'Dekan') + '">' +
        '<div class="hint">Dicetak di atas nama Anda pada SK dan Berita Acara yang Anda tandatangani.</div></div>' : '') +
      '<button class="btn primary" type="submit" data-busy="Menyimpan…">Simpan profil</button></form>' +
      '<form class="card pad" id="fPw"><h3 style="font-size:16px;margin-bottom:14px">Ganti password</h3>' +
      '<div class="field"><label class="f">Password lama</label><input type="password" name="lama" required autocomplete="current-password"></div>' +
      '<div class="field"><label class="f">Password baru</label><input type="password" name="baru" minlength="8" required autocomplete="new-password"></div>' +
      '<div class="field"><label class="f">Ulangi password baru</label><input type="password" name="baru2" minlength="8" required autocomplete="new-password"></div>' +
      '<button class="btn primary" type="submit" data-busy="Menyimpan…">Ganti password</button></form></div>' +
      (u.role === 'pejabat' ? '<div class="card pad" id="spesimenBox" style="margin-top:16px"><h3 style="font-size:16px;margin-bottom:6px">Spesimen tanda tangan <span class="small muted" style="font-weight:500">(opsional)</span></h3>' +
        '<p class="small muted" style="margin:0 0 12px">Ditampilkan di samping kode QR pada SK dan Berita Acara yang Anda tandatangani. Gunakan foto/pindaian tanda tangan bertinta gelap di atas kertas putih; latar putih otomatis dibuat transparan.</p>' +
        '<div class="spes-prev" id="spesPrev"><span class="small muted">Memuat…</span></div>' +
        '<div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap"><label class="btn sm">Pilih gambar…<input type="file" id="spesFile" accept="image/png,image/jpeg" hidden></label>' +
        '<button class="btn sm ghost" id="spesHapus" hidden data-busy="Menghapus…">Hapus spesimen</button></div></div>' : '');
    if (u.role === 'pejabat') muatSpesimen();
    app.onchange = function (e) {
      if (e.target.id !== 'spesFile' || !e.target.files[0]) return;
      var f = e.target.files[0]; e.target.value = '';
      olahSpesimen(f).then(function (dataUrl) { return api('simpanSpesimen', { spesimen: dataUrl }); })
        .then(function (r) { tampilSpesimen(r.spesimen); S.user.punyaSpesimen = true; saveSession(S.token, S.user); toast('Spesimen tanda tangan disimpan.', 'ok'); })
        .catch(function (er) { toast(er.message, 'err'); });
    };
    app.onclick = function (e) {
      if (e.target.id !== 'spesHapus' || !confirm('Hapus spesimen tanda tangan? Dokumen berikutnya hanya memuat kode QR.')) return;
      busy(e.target, function () { return api('simpanSpesimen', { spesimen: '' }).then(function () { tampilSpesimen(''); S.user.punyaSpesimen = false; saveSession(S.token, S.user); toast('Spesimen dihapus.', 'ok'); }); });
    };
    app.onsubmit = function (e) {
      e.preventDefault();
      var f = e.target, d = formData(f), btn = $('button[type=submit]', f);
      if (f.id === 'fProf') {
        if (u.role !== 'mahasiswa') { d.konsentrasi = u.konsentrasi || ''; d.angkatan = u.angkatan || ''; }
        busy(btn, function () { return api('simpanProfil', d).then(function (nu) { saveSession(S.token, nu); renderTopbar(location.hash); toast('Profil disimpan.', 'ok'); }); });
      } else {
        if (d.baru !== d.baru2) { toast('Password baru tidak sama.', 'err'); return; }
        busy(btn, function () { return api('gantiPassword', d).then(function () { f.reset(); toast('Password berhasil diganti.', 'ok'); }); });
      }
    };
  }

  window.addEventListener('hashchange', router);
  router();
})();
