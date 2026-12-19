# Optimasi Reports

Halaman dan ekspor BOD memakai satu pembacaan PostgreSQL untuk seluruh dataset laporan. Sebelumnya pembacaan ORM di dalam satu transaksi menghasilkan 29 SELECT pada data yang diukur; `Promise.all` tidak menjalankan query secara paralel pada koneksi transaksi yang sama.

Pembacaan tetap menggunakan transaksi RepeatableRead, batas tunggu 5 detik dan timeout 30 detik. Satu statement membentuk snapshot yang konsisten tanpa cache lintas permintaan. Nominal dan kuantitas dikonversi menjadi teks sebelum JSON didekode agar presisinya tetap utuh. Relasi SPH, invoice proyek arsip, data umum Target Tim dan filter periode mengikuti aturan sebelumnya.

Setiap dataset memiliki sentinel baris ke-5001. Kelebihan data menghasilkan pesan untuk mempersempit cakupan; tidak memotong laporan diam-diam. Daftar pilihan proyek tetap lengkap ketika satu proyek dipilih. Relasi SPH ke PO mempunyai batas keseluruhan tersendiri.

Grafik web dimuat sebagai chunk terpisah ketika slide grafik ditampilkan. Grafik dan tabel pada PDF, chart/tabel PowerPoint yang dapat diedit, serta seluruh lembar Excel tetap dibuat dari model laporan yang sama.

## Pengukuran sebelum rilis

Pembandingan menggunakan sumber data produksi dalam transaksi READ ONLY, tanpa perubahan data bisnis. Waktu database berikut merupakan pengukuran dari lingkungan audit dan bukan waktu muat halaman lengkap.

| Pengukuran | Sebelumnya | Optimasi |
| --- | ---: | ---: |
| SELECT per laporan | 29 | 1 |
| Pembacaan hangat | 867 ms | 181 ms |
| Pembacaan pertama pada rangkaian pengujian | 1.491 ms | 219 ms |

Hasil serialisasi laporan cocok: 67 slide dan 22 lembar data, termasuk semua angka dan rincian dokumen. Pengukuran HTTP produksi sebelum rilis: 11.175 ms, 8.699 ms dan 8.295 ms; median 8.699 ms. Pengukuran sesudah rilis dilakukan dengan metode yang sama karena cache koneksi dan jaringan memengaruhi waktunya.

## Validasi

- Uji snapshot terhadap database PostgreSQL terisolasi: uang di atas batas integer JavaScript, kuantitas empat desimal, invoice proyek arsip, pembayaran, SPH dengan beberapa PO, filter tahun/proyek dan metadata tanggal.
- Uji otorisasi sebelum query, satu pembacaan per permintaan, data segar setelah perubahan, demo tanpa query, filter berbahaya tetap parameter, serta penolakan overflow proyek dan relasi SPH.
- Uji opsi proyek lengkap pada portofolio yang melebihi 5.000 proyek, sementara laporan satu proyek tetap dapat dibuat.
- Seluruh 145 unit/regression tests, build/TypeScript, lint dan uji HTTP lulus, termasuk PDF, PowerPoint dan Excel BOD/customer.
- Browser fixture terisolasi memverifikasi grafik dimuat saat slide dipilih, mode presentasi, perpindahan slide 7 ke 8 dan penutupan dengan Escape. Tidak ada console error pada pemeriksaan itu.

Tidak ada migrasi database, perubahan izin, perubahan data bisnis atau dependensi baru.
