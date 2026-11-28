from PIL import Image, ImageDraw, ImageFont
import os

OUT = r"D:\Builds\IIT-Bombay-hackathon\scholarshipsathi\e2e\fixtures"
os.makedirs(OUT, exist_ok=True)

# English fixture: 1600x1000 white, large black text
en_path = os.path.join(OUT, "english_income.png")
img = Image.new("RGB", (1600, 1000), "white")
d = ImageDraw.Draw(img)
try:
    font = ImageFont.truetype("C:\\Windows\\Fonts\\arial.ttf", 56)
    small = ImageFont.truetype("C:\\Windows\\Fonts\\arial.ttf", 44)
except Exception:
    font = ImageFont.load_default()
    small = font
d.text((80, 80), "Student Name: Rohan Verma", fill="black", font=font)
d.text((80, 240), "Annual Family Income: Rs 240000", fill="black", font=font)
d.text((80, 400), "Category: OBC", fill="black", font=font)
d.text((80, 560), "College: Sample College", fill="black", font=small)
img.save(en_path)
print("wrote", en_path, os.path.getsize(en_path))

# Hindi fixture: simple words to avoid complex shaping issues
hi_path = os.path.join(OUT, "hindi_doc.png")
img2 = Image.new("RGB", (1600, 1000), "white")
d2 = ImageDraw.Draw(img2)
try:
    hfont = ImageFont.truetype("C:\\Windows\\Fonts\\mangal.ttf", 60)
except Exception:
    hfont = ImageFont.load_default()
d2.text((80, 80), "छात्र नाम रोहन वर्मा", fill="black", font=hfont)
d2.text((80, 260), "आय 240000", fill="black", font=hfont)
d2.text((80, 440), "जाति OBC", fill="black", font=hfont)
img2.save(hi_path)
print("wrote", hi_path, os.path.getsize(hi_path))

# Digital PDF with text layer (minimal raw PDF)
pdf_text_path = os.path.join(OUT, "digital.txt")
open(pdf_text_path, "w", encoding="utf-8").write("Rohan Verma 240000 OBC")
print("wrote", pdf_text_path)
