# Audit dashboard, pembayaran dan material — 21 Desember 2026

Pemeriksaan melanjutkan rilis `0f54019`. Dua masalah direproduksi sebelum diperbaiki menggunakan modul action aktual dan data sintetis.

| Alur | Temuan | Perbaikan |
| --- | --- | --- |
| Pembayaran invoice | Mengirim ulang formulir pembayaran yang kemudian sudah dibatalkan masih menghasilkan pesan sukses “sudah tercatat”, walaupun pembayaran tidak lagi masuk saldo. | Retry memeriksa status pembatalan setelah kecocokan actor dan seluruh isi pembayaran. Pembayaran yang dibatalkan menghasilkan kesalahan jelas dan memerlukan formulir baru untuk pembayaran pengganti. Pemeriksaan berlaku pula pada jalur benturan unique key. |
| Progres material | Action edit manual menerima perubahan penerimaan/pemasangan pada proyek Closed/Cancelled; tombol edit juga masih tersedia. | Status proyek diperiksa di dalam transaksi setelah penguncian proyek. Perubahan ditolak sebelum menulis material/audit dan tombol edit disembunyikan. Proyek harus dibuka kembali untuk koreksi progres. Retur gudang historis tetap memakai alur transaksi asal yang sudah ada. Koreksi eksplisit item BoQ pada proyek Closed tetap tersedia dengan pemeriksaan transaksi dan auditnya sendiri. |
| Pembacaan dashboard | Ringkasan lengkap membutuhkan banyak pembacaan database terpisah sehingga lambat dan dapat mencampur kondisi dari waktu berbeda. | Proyek, material, tindakan, milestone dan seluruh ringkasan Admin/PM dibaca dalam satu statement PostgreSQL. Agregasi tiap modul terpisah untuk mencegah pelipatan nilai. Tidak ada cache lintas permintaan atau batas baru pada jumlah proyek. |

Snapshot mengubah nominal dan quantity menjadi teks sebelum JSON didekode, lalu memakai perhitungan Decimal/BigInt yang sudah ada. Tanggal kalender dibaca sebagai YYYY-MM-DD dan dihidrasi sebagai UTC. Piutang invoice tetap mencakup proyek diarsipkan; pembayaran dibatalkan dikecualikan. Satu SPH yang terhubung ke beberapa PO tetap dihitung sekali. Jalur daftar site melewati seluruh sumber ringkasan yang tidak diperlukan. Dashboard Viewer tetap menggunakan proyeksi izin terpisah; query lengkap menolak peran selain Admin/Project Manager sebelum mengakses database.

## Validasi

- Seluruh 188 unit/regression tests lulus. Dua regresi baru terlebih dahulu gagal terhadap kode lama dan lulus setelah perbaikan.
- Snapshot diuji dengan PostgreSQL terisolasi dari seluruh migration, mencakup nominal melebihi presisi aman Number, quantity empat desimal, batas stok, proyek aktif/hold/closed/cancelled/arsip, SPH dengan beberapa PO, piutang historis, status pembayaran, backlog dan rentang milestone 30 hari.
- Perbandingan versi lama/baru dalam transaksi produksi READ ONLY menghasilkan dashboard identik untuk 69 proyek. Pembacaan turun dari 21 SELECT menjadi satu; dua sampel final lama 825/619 ms dan baru 80/66 ms. Ini metrik pembacaan data pada sampel tersebut, bukan jaminan waktu buka halaman pada semua koneksi.
- Build produksi/TypeScript dan lint berkas terkait lulus. Seluruh regresi HTTP melalui server produksi lokal dan database sintetis lulus, termasuk retry pembayaran yang dibatalkan, penolakan material proyek terminal, koreksi BoQ Closed, retur historis, izin Viewer/PM, laporan BOD/customer PDF/PPTX/XLSX dan penggantian password/sesi.

Audit tidak mengisi atau mengubah nilai proyek, stok, tanggal selesai, pembayaran, ataupun password akun produksi. Tidak ada migration, dependensi baru, layanan berbayar atau perubahan hak akses yang diterapkan.
