from pathlib import Path
from reportlab.pdfgen import canvas
folder=Path('personal-test-data');folder.mkdir(exist_ok=True)
pdf=canvas.Canvas(str(folder/'synthetic.pdf'));pdf.setTitle('Synthetic CV test, no personal information');pdf.drawString(60,780,'Synthetic Candidate');pdf.drawString(60,755,'Chef de Partie');pdf.drawString(60,730,'This is a synthetic resume fixture, not personal data.');pdf.save()
