// Stub from ARCH.md ## API contract. The backend-builder replaces it.
// It returns the contract example with the header x-stub: 1.

const example = "product_id,product_name,switch_on,verdict,reason,tryon_photo_url,photo_kind,category,tryon_title,tryon_seconds,attempts\nweekender,The Weekender,yes,ready,,https://hackthefashion-global-26.ericzou.dev/catalog/weekender-2.jpg,ghost_mannequin,top,Navy and white striped cotton long-sleeve shirt,21.4,1\nsunday-dot,Sunday Dot Dress,yes,ready,,https://hackthefashion-global-26.ericzou.dev/catalog/sunday-dot-2.jpg,on_model,dress,Black midi dress with small white polka dots,24.8,2\nharbour-tee,Harbour Tee,no,leave_off,The wave graphic moved to the sleeve,https://hackthefashion-global-26.ericzou.dev/catalog/harbour-tee-3.jpg,ghost_mannequin,top,Off-white cotton crew-neck T-shirt with a printed red wave graphic,23.3,1\n";

export async function GET() {
  return new Response(example, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="preflight-run_7Kq2Xw9pLm4z.csv"',
      "x-stub": "1",
    },
  });
}
