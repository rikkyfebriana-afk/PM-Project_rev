# Audit alur Project Control Center — 18 Desember 2026

Alur utama berfungsi, tetapi audit menemukan lima bug yang perlu diperbaiki sebelum aplikasi dinyatakan siap tanpa catatan. Kelima perbaikan sudah dibuat pada kode lokal. Produksi yang diperiksa masih commit `1c16fab`; tidak ada perubahan data bisnis maupun rilis produksi selama audit ini.

## Temuan dan perbaikan

| Prioritas | Temuan yang direproduksi | Dampak | Perbaikan lokal |
| --- | --- | --- | --- |
| Tinggi | Viewer dengan izin BOQ, tanpa FINANCE, menerima budget Finance dan selisihnya di halaman/payload BoQ. | Nilai di luar izin Viewer dapat terlihat; ini bukan sekadar tombol yang salah tampil. | Query budget harus lolos scope FINANCE tersendiri. Tanpa izin, nilainya `null` dan kartu perbandingan disembunyikan. Harga/HPP dan total BoQ tetap mengikuti izin BOQ. |
| Tinggi | Draft BoQ manual, impor atau pembaruan jumlah pesanan dapat menghilangkan SKU yang sudah dipesan/diterima/dipasang/diambil dari gudang. Guard sebelumnya hanya berlaku pada Draft dari tombol hapus. | Persetujuan dapat menonaktifkan material yang sudah digunakan dan menurunkan budget tanpa rekonsiliasi. Riwayat tidak dihapus, tetapi material menghilang dari daftar aktif. | Semua jalur persetujuan memeriksa supply material yang dihilangkan di dalam transaksi dan lock proyek yang sama. Penolakan mempertahankan baseline, material, budget, biaya dan audit persetujuan. |
| Sedang | Permintaan login salah bersamaan menulis penghitung berdasarkan snapshot lama. | Banyak percobaan dapat dihitung sebagai satu sehingga penguncian lima percobaan tidak efektif. | Lock baris akun, baca keadaan terbaru, lalu hitung percobaan atau izinkan login. Akun yang baru terkunci/nonaktif atau password yang berubah saat verifikasi tidak dapat diloloskan oleh snapshot lama. |
| Sedang | Proyek lama tanpa paket melewati pemeriksaan milestone dan action item saat penutupan. | Proyek dapat menjadi Closed dan memenuhi syarat invoice saat FAT/tindak lanjut masih terbuka. | Pemeriksaan pekerjaan/proof tetap berjalan meski belum ada paket. Proyek lama yang benar-benar tanpa catatan pekerjaan tetap dapat mengikuti penutupan master. |
| Sedang | Error/timeout metadata penyimpanan dianggap sebagai file yang tidak cocok lalu status upload menjadi FAILED permanen. | File yang sebenarnya sudah diunggah tidak dapat diverifikasi ulang pada intent yang sama. | Gangguan/metadata belum lengkap menghasilkan respons retryable 503 dan tetap PENDING, tanpa menghapus file. Tombol verifikasi ulang menggunakan intent yang sama. Metadata valid yang benar-benar tidak cocok tetap ditolak dan diaudit. |

Lokasi utama: `lib/boq/queries.ts`, `components/boq/boq-cost-workspace.tsx`, `app/actions/boq.ts`, `app/actions/auth.ts`, `lib/project-hub/transactions.ts`, `app/api/documents/[id]/complete/route.ts`, dan `components/modules/document-upload.tsx`.

## Cakupan alur

| Alur | Verifikasi |
| --- | --- |
| Login, Admin, Project Manager, Viewer | Auth, izin per proyek/modul, bulk grant/revoke, pembatasan mutasi, ekspor dan akses dokumen; regresi isolasi budget Finance dan penguncian login bersamaan. |
| SPH → beberapa PO Customer | Nomor, tanggal, nilai tepat, konflik versi, link/unlink beberapa PO, perhitungan konversi dan status. |
| Project → jumlah pesanan → BoQ | Master, banyak item pesanan, satuan, perhitungan per unit, perubahan quantity, revisi Draft, approval, HPP dan budget. |
| BoQ → gudang → pemakaian/retur | Approved baseline, rekonsiliasi supply, receipt/issue/return, ledger dan saldo, retry, transaksi bersamaan, koreksi kode/satuan tanpa mengubah saldo. |
| Material Status Order | Restock, status order, penerimaan parsial, kelebihan penerimaan, pembatalan dan unit/version guard. |
| Fabrication → FAT → Delivery → Site Work → BAST | Target/realisasi/acceptance, proof wajib, punch list, serah terima parsial, Time Plan dan syarat penutupan termasuk proyek lama. |
| Finance dan Invoice | Actual cost dari ledger, void, idempotensi, eligibility proyek/PO selesai, pembayaran parsial, overpayment/race, pelunasan dan dashboard. |
| Target Tim | PIC tanpa akun, realisasi, jadwal ulang, backlog, hapus manual, audit dan ringkasan WhatsApp manual. Tidak mengirim pesan WhatsApp sungguhan. |
| Dashboard dan Reports | Filter kategori/site, ringkasan PO/invoice, laporan rinci BOD/customer, PDF, PowerPoint dan Excel, batas akses dan cakupan customer. |

## Hasil pemeriksaan produksi

- 21 halaman berhasil dibaca dengan respons HTTP 200, termasuk daftar site dengan kategori yang valid.
- Lima unduhan laporan umum berhasil dan menggunakan cache private/no-store.
- Laporan BOD dan laporan progress customer masing-masing lulus pemeriksaan PDF, PowerPoint dan Excel. Jumlah PO terbuka/proyek Done pada laporan customer sesuai database.
- Tidak ada error runtime yang ditemukan oleh Vercel pada jendela 24 jam yang diperiksa. Ini tidak menjamin tidak ada error di luar jendela/retensi penyedia.
- Cookie sesi memiliki Secure, HttpOnly dan SameSite; akses anonim ke dashboard, laporan dan dokumen ditolak; logout diverifikasi.
- Login produksi pada layar lebar 515 px tidak memiliki overflow horizontal, password tersamarkan, dan tidak mengeluarkan console error selama pemeriksaan itu.
- Cakupan data saat audit: 69 proyek yang belum diarsipkan, 123 SKU gudang, 10 revisi BoQ, dan 0 invoice.

Pemeriksaan database berjalan dalam `BEGIN READ ONLY`. Tidak ditemukan ketidaksesuaian pada saldo gudang terhadap ledger, net pengambilan material, retur, penerimaan order, actual cost terhadap opening balance+biaya, material aktif terhadap baseline, jumlah terpasang terhadap penerimaan, line total BoQ, baseline approved ganda, saldo pembayaran invoice, konsistensi proyek Closed atau penyelesaian target. Tidak ditemukan tabel public tanpa RLS yang sekaligus mempunyai privilege data untuk anon/authenticated pada pemeriksaan metadata terbatas ini.

## Data yang perlu dilengkapi pemilik proyek

| Kode proyek | Nomor PO | Catatan |
| --- | --- | --- |
| SOA001-0526 | 173848 | Status PO Completed, tanggal penyelesaian PO belum diisi. |
| SOT001-0526 | 173842 | Status PO Completed, tanggal penyelesaian PO belum diisi. |

Tanggal tidak diisi otomatis karena harus berdasarkan tanggal penyelesaian yang sebenarnya. Tanpa tanggal, grafik PO selesai per bulan tidak dapat menempatkan kedua PO tersebut secara tepat.

## Validasi perbaikan lokal

- 144 unit/regression tests lulus, termasuk query BoQ dengan scope aktual, login paralel dan retry verifikasi dokumen.
- Build produksi dan pemeriksaan TypeScript lulus.
- Lint kode aplikasi dan helper pengujian lulus.
- Seluruh regresi HTTP setelah perbaikan lulus, termasuk 12 kombinasi omission manual/impor/refresh, penutupan proyek lama, Viewer BOQ tanpa FINANCE, serta sepuluh percobaan login salah bersamaan.
- Impor BoQ dengan penyimpanan eksternal dimodelkan menggunakan fixture dokumen/revisi impor pada database lokal, lalu melewati server approval sebenarnya. Penyimpanan cloud tidak dipanggil dari fixture.

## Batas audit dan tindak lanjut

Produksi diperiksa baca-saja terhadap data bisnis. Invoice/payment, pengambilan stok, perubahan izin, penutupan dan penolakan transaksi diuji menggunakan data sintetis terisolasi; tidak melakukan transaksi uji pada proyek pelanggan. Upload cloud end-to-end belum dilakukan pada produksi. Penanganan kegagalan storage diuji melalui handler route aktual dengan I/O storage/database yang diganti fixture.

Supabase MCP menolak akses ke endpoint issues/advisors, sehingga audit advisory Supabase lengkap belum tersedia. Pemeriksaan metadata langsung tidak menggantikan pentest atau seluruh pemeriksaan platform tersebut.

Halaman Reports memerlukan sekitar 11 detik pada dua pengamatan HTTP dari lingkungan audit (termasuk jaringan). Setelah bug prioritas dirilis, ukur waktu server dan ukuran payload untuk menentukan kebutuhan pagination/lazy loading slide serta optimasi query. Belum ada perubahan performa atau region deployment pada audit ini.

Rilis kelima perbaikan kode tidak memerlukan migrasi database baru. Jika rilis bermasalah, kode dapat dikembalikan ke commit produksi `1c16fab` tanpa memulihkan/mengubah data bisnis.
