raw = b"""%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 600 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 120>>stream
BT /F1 18 Tf 40 200 Td (Rohan Verma 240000 OBC) Tj ET
BT /F1 14 Tf 40 160 Td (Sample College Fee 50000) Tj ET
endstream
endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF"""
open(r"D:\Builds\IIT-Bombay-hackathon\scholarshipsathi\e2e\fixtures\digital.pdf","wb").write(raw)
print("digital pdf ok")
