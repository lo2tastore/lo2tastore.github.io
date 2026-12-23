import sys, numpy as np
from PIL import Image
from scipy import ndimage

NAVY=(11,22,48)
def matte(src, dst, thresh=14.0, feather=26.0):
    im=Image.open(src).convert('RGB'); a=np.array(im).astype(float)
    h,w,_=a.shape
    border=np.concatenate([a[:8].reshape(-1,3),a[-8:].reshape(-1,3),a[:,:8].reshape(-1,3),a[:,-8:].reshape(-1,3)])
    bg=np.median(border,axis=0)
    d=np.sqrt(((a-bg)**2).sum(axis=2))
    fg=d>thresh
    fg=ndimage.binary_opening(fg, np.ones((3,3)))
    fg=ndimage.binary_closing(fg, np.ones((5,5)))
    # fill only small holes: a ring's open centre and the gaps between its flowers are
    # real see-through areas and must stay transparent, otherwise they paste the source
    # white background onto the card as a white patch
    filled=ndimage.binary_fill_holes(fg)
    holes=filled & ~fg
    if holes.any():
        hl,hn=ndimage.label(holes)
        sizes=ndimage.sum(holes,hl,range(1,hn+1))
        small=np.zeros(hn+1,bool)
        for i,sz in enumerate(sizes,1):
            if sz<=0.0015*h*w: small[i]=True
        fg=fg | small[hl]
    lab,n=ndimage.label(fg)
    if n>1:
        sizes=ndimage.sum(fg,lab,range(1,n+1))
        keep=np.zeros(n+1,bool)
        for i,s in enumerate(sizes,1):
            if s> 0.004*h*w: keep[i]=True
        fg=keep[lab]
    alpha=np.clip(d/feather,0,1)
    alpha=np.where(fg, np.maximum(alpha,0.35), 0.0)
    # same rule as fg: keep big see-through areas (a ring's centre) open
    ab=alpha>0.02
    af=ndimage.binary_fill_holes(ab)
    ah=af & ~ab
    if ah.any():
        ahl,ahn=ndimage.label(ah)
        asz=ndimage.sum(ah,ahl,range(1,ahn+1))
        asmall=np.zeros(ahn+1,bool)
        for i,sz in enumerate(asz,1):
            if sz<=0.0015*h*w: asmall[i]=True
        ab=ab | asmall[ahl]
    alpha=ab*1.0
    alpha=np.clip(ndimage.gaussian_filter(alpha,0.7),0,1)
    core=ndimage.binary_erosion(alpha>=0.99, ndimage.generate_binary_structure(2,2), iterations=2)
    if core.sum()==0:
        core=ndimage.binary_erosion(alpha>=0.5, ndimage.generate_binary_structure(2,2), iterations=1)
    # Two things a plain studio photo leaves behind that read as smudges on the cream
    # card: the soft ground shadow around the product, and the shadow the product casts
    # inside its own opening (a ring's centre). The opening is enclosed by the product's
    # solid core, so clear everything inside it, and kill neutral near-white pixels that
    # sit outside the core's hull. Product pixels - white pearls, a white sole - are core
    # and are never touched.
    sat=a.max(axis=2)-a.min(axis=2)
    neutral=(sat<=7)&(a.min(axis=2)>=224)
    hull=ndimage.binary_dilation(ndimage.binary_fill_holes(core), np.ones((3,3)), iterations=8)
    kill=neutral&(~hull)&(alpha>0)
    if kill.any(): alpha[kill]=0.0
    # the opening of a ring holds the product's own cast shadow, which the plain matte
    # keeps; find that opening from the solid metal only (a strict distance from the
    # background), fill it and clear it, so the card shows through the ring
    strict=ndimage.binary_opening(d>60.0, np.ones((3,3)))
    if strict.any():
        holes=ndimage.binary_fill_holes(strict) & ~strict
        if holes.any():
            holes=ndimage.binary_erosion(holes, np.ones((3,3)), iterations=2)
            alpha[holes]=0.0
    ind=ndimage.distance_transform_edt(~core, return_distances=False, return_indices=True)
    rgb=a[tuple(ind)]
    out=np.dstack([rgb, alpha*255.0]).astype(np.uint8)
    Image.fromarray(out,'RGBA').save(dst)
    A=alpha
    ys,xs=np.where(A>0.02)
    print('%-26s %dx%d bg=%s fg_px=%d coverage=%.1f%% bbox y%d-%d x%d-%d'%(
        dst.split('/')[-1],w,h,bg.round(0).astype(int),int((A>0.5).sum()),100*(A>0.5).mean(),
        ys.min(),ys.max(),xs.min(),xs.max()))
    return dst

def navy3x(png, out, scale=1.0):
    a=np.array(Image.open(png).convert('RGBA')).astype(float)
    h,w,_=a.shape
    al=(a[:,:,3:4]/255.0)
    comp=a[:,:,:3]*al+np.array(NAVY)*(1-al)
    img=Image.fromarray(comp.astype(np.uint8))
    if scale!=1.0: img=img.resize((int(w*scale),int(h*scale)), Image.LANCZOS)
    img.save(out); print('render',out,img.size)

if __name__=='__main__':
    for name in sys.argv[1:]:
        src='assets/tiles/%s.png'%name
        dst='assets/tiles/%s-cut.png'%name
        matte(src,dst)
        navy3x(dst,'/downloads/shots/tile-%s-navy3x.png'%name, 1.6)
