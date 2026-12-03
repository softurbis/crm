import zipfile, os, sys
for d in sys.argv[1:]:
    z = zipfile.ZipFile(d); n = [x for x in z.infolist() if not x.filename.endswith('/')]; tmp = d + '.tmp'
    with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as w:
        for x in n: w.writestr(x.filename, z.read(x.filename))
    z.close(); os.replace(tmp, d)
