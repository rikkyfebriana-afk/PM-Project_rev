# Audit alur lanjutan — 19 Desember 2026

Audit melanjutkan pemeriksaan setelah rilis `1132bd6` (optimasi Reports). Fokus pemeriksaan adalah transaksi ulang, formulir yang masih terbuka ketika master berubah, serta konsistensi pekerjaan pada proyek Closed.

## Temuan dan perbaikan

| Alur | Masalah yang direproduksi | Perbaikan |
| --- | --- | --- |
| Finance: catat biaya | Token permintaan lama dengan nominal/kategori/uraian/referensi/tanggal berbeda tetap mendapat pesan sukses, padahal transaksi lama tidak berubah. | Pengiriman ulang harus cocok dengan seluruh isi yang sudah tercatat. Representasi nominal setara tetap dianggap sama. Isi berbeda ditolak; permintaan untuk biaya yang sudah dibatalkan tidak mengaku dicatat ulang. Tidak menambah biaya atau audit pada retry. |
| Material Status Order: buat draft | Form berisi jumlah dalam M dapat membuat draft dalam PCS jika satuan master diubah sebelum submit. Perubahan satuan sah ketika stok nol dan belum ada transaksi/order aktif. | Form menyertakan satuan yang dilihat pengguna. Setelah lock stok, satuan wajib sesuai sebelum draft dibuat. Form lama atau tanpa satuan ditolak. Retry persis tetap mengenali draft sebelumnya, termasuk jika draft kemudian dibatalkan. |
| Project: rincian pesanan pada Closed | Paket produksi qty 1 yang sudah selesai dapat dinaikkan menjadi qty 2 sementara proyek tetap Closed; kesiapan penutupannya kemudian menjadi tidak lengkap. Paket baru juga dapat menambah pekerjaan pada proyek tersebut. | Bila proyek Closed sudah memiliki pekerjaan berbasis paket, perubahan jumlah/satuan atau penambahan pesanan memerlukan buka kembali proyek. Koreksi kode/nama/site tanpa mengubah jumlah/satuan, retry persis, dan pelengkapan metadata proyek Closed lama tanpa pekerjaan berbasis paket tetap mengikuti alur sebelumnya. |

Lokasi utama: `app/actions/finance.ts`, `lib/material-orders/validation.ts`, `lib/material-orders/transactions.ts`, `components/material-orders/material-order-form.tsx`, dan `lib/project-orders/transactions.ts`.

## Pemeriksaan produksi baca-saja

- 21 halaman berhasil dibuka dan lima unduhan PDF/Excel umum valid serta private/no-store.
- Saldo gudang sesuai ledger; net pengambilan, batas retur, penerimaan order, actual cost, baseline BoQ aktif, total item, pembayaran dan status Closed konsisten pada pemeriksaan yang dijalankan.
- Akses anonim ditolak, cookie sesi terlindungi, filter laporan tidak valid ditolak, dokumen yang tidak ada tidak dapat diunduh, dan logout berhasil.
- Tidak ada kelompok error runtime pada jendela Vercel 24 jam yang diperiksa sebelum rilis perbaikan ini.
- Cakupan data: 69 proyek belum diarsipkan, 123 SKU dan 10 revisi BoQ. Belum ada invoice, pembayaran aktif, biaya aktif, order material atau pekerjaan berbasis paket pada saat pembacaan; pengujian transaksi fitur tersebut menggunakan data sintetis terisolasi.

Pemeriksaan database memakai transaksi READ ONLY dan tidak mengubah data bisnis. Dua PO berstatus Completed masih belum memiliki tanggal selesai: SOA001-0526 / 173848 dan SOT001-0526 / 173842. Tanggal harus diisi berdasarkan kejadian sebenarnya agar grafik bulanan tepat.

## Validasi

- 153 unit/regression tests lulus, termasuk transaksi produksi yang dijalankan melalui harness I/O terisolasi.
- Regresi HTTP mencakup penolakan perubahan isi token biaya, retry biaya yang dibatalkan, satuan order lama/tidak ada, retry setelah pembatalan order, dan perubahan jumlah/satuan/paket pada Closed terstruktur.
- Build produksi/TypeScript dan lint berkas terkait lulus.
- Seluruh pengujian HTTP gabungan lulus, termasuk alur gudang/retur, HPP/budget BoQ, invoice/pembayaran, SPH, hak akses, penutupan proyek, serta ekspor PDF/PowerPoint/Excel BOD dan customer.

Tidak ada migrasi database, dependensi, perubahan harga layanan atau perubahan izin baru. Pengujian cloud upload end-to-end produksi tetap di luar pemeriksaan ini; pengujian kegagalan storage menggunakan fixture terisolasi seperti audit sebelumnya.
