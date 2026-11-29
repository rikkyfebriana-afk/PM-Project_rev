# Detail proyek terpadu

Buka **Projects**, lalu klik nama proyek untuk membuka pusat pelaksanaan proyek. Fabrication, FAT, Delivery, dan Site Work tersedia sebagai tab pada proyek yang sama. Tautan detail juga tersedia dari portfolio dashboard dan register operasional lama.

## Site, paket, dan template

Admin atau Project Manager menambahkan site/lokasi, kemudian paket pekerjaan. Satu paket mempunyai kode, nama, jumlah target, satuan, PIC, identitas/nomor seri, jadwal, dan catatan. Beberapa paket pada proyek yang sama dapat berjalan pada tahap berbeda.

Template Supply memakai Delivery; Fabrication memakai Fabrication → FAT → Delivery; Supply & Installation memakai Fabrication → FAT → Delivery → Installation → BAST. Tahap yang berlaku dapat ditentukan saat paket dibuat. Setelah pencatatan tahap dimulai, template/tahapan dikunci agar lingkup yang belum selesai tidak hilang. Semua batch dalam satu paket memakai satuan paket. Nomor seri berupa catatan identitas; bukan inventaris nomor seri otomatis.

## Batch per tahap

Tambahkan batch/pemeriksaan/pengiriman di tab yang sesuai, pilih paket dan isi jumlah target batch. Jumlah target seluruh batch pada tahap tersebut tidak boleh melebihi target paket. Detail aktivitas kecil seperti assembly mekanikal dan wiring dicatat sebagai checklist atau pekerjaan Time Plan, bukan batch unit yang sama berulang kali.

- Fabrication: realisasi berarti jumlah produk selesai. Catat gambar kerja, pemeriksaan internal, checklist, dan foto.
- FAT: realisasi berarti jumlah lulus. Catat pemeriksa, hasil pengujian, nomor laporan, checklist dan punch list. Catat draft terlebih dahulu agar laporan pengujian dapat diunggah.
- Delivery: pisahkan jumlah dikirim dan jumlah diterima site. Setiap pengiriman dapat mempunyai DO, ekspedisi, kendaraan, tujuan, penerima, kondisi barang, dan identitas unit sendiri. Progress Delivery mengikuti jumlah diterima.
- Site Work: realisasi instalasi dibatasi barang yang sudah diterima. Catat kesiapan lokasi, checklist instalasi/commissioning, kendala dan tindak lanjut. BAST dapat dicatat bertahap sesuai unit yang telah selesai dipasang.

FAT tidak dapat melebihi jumlah fabrikasi selesai; pengiriman tidak dapat melebihi jumlah lulus FAT jika tahap FAT berlaku; instalasi tidak dapat melebihi barang diterima; BAST tidak dapat melebihi instalasi selesai. Koreksi jumlah tahap sebelumnya diperiksa kembali terhadap realisasi tahap berikutnya.

Status selesai memerlukan pencapaian target batch, tanggal aktual yang konsisten, checklist selesai, dan penyelesaian punch list. FAT, Delivery dan BAST memerlukan bukti serta referensi yang sesuai. Pembukaan kembali atau pengurangan jumlah yang sudah tercatat memerlukan alasan. Seluruh perubahan tersimpan dalam jejak audit.

## Time Plan, target harian, dan biaya

Batch dapat ditautkan ke satu pekerjaan Time Plan dengan fase yang sama. Realisasi batch memperbarui pekerjaan terkait; ketika acuan Time Plan aktif, progress keseluruhan proyek mengikuti bobot Time Plan. Progress proyek tidak dihitung dengan merata-ratakan fase atau menjumlahkan quantity dari paket berbeda satuan.

Pilihan membuat target harian menyalin konteks pekerjaan ke formulir Target Tim. Periksa tanggal, PIC dan jumlah sebelum menyimpan. PIC dapat berupa nama anggota tanpa akun. Penyelesaian target harian tidak otomatis menyatakan produk telah lulus FAT, dikirim, atau terpasang; realisasi operasional tetap membutuhkan pencatatan dan buktinya.

Tab Perencanaan menampilkan Time Plan, BoQ/HPP, material proyek, biaya, dan target harian sesuai izin. Pencatatan paket tidak memindahkan stok atau membuat biaya aktual. Pengambilan gudang dan pencatatan Finance tetap menggunakan alur yang sudah ada.

## Riwayat dan akses

Catatan milestone lama tetap ditampilkan tanpa dibuatkan paket atau quantity fiktif. Catatan tersebut dapat diperbarui melalui formulir lama di detail proyek. Record berbasis paket dikelola melalui formulir paket agar satuan, jumlah, bukti dan urutan tahap diperiksa bersama.

Admin dan Project Manager mempunyai akses penuh. Viewer hanya menerima data untuk proyek dan modul yang diizinkan: PO, Operasional, BoQ, Material, Dokumen, Time Plan, Target Tim, dan Finance diperiksa terpisah. Tab tersembunyi tidak memasukkan data terlarang ke halaman. Jejak audit perubahan hanya tersedia bagi Admin/PM.

Kesiapan penutupan memeriksa tahap yang berlaku, pekerjaan dan tindak lanjut yang belum selesai. Setelah proyek ditutup, data tetap dapat dibaca; perubahan operasional memerlukan pembukaan kembali proyek. Invoice tetap mengikuti ketentuan proyek Closed dan PO Customer selesai. Tidak ada layanan berbayar tambahan atau pengiriman pesan otomatis.
